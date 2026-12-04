import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';

function getGitInfo() {
  try {
    const shortSha = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
    const fullSha = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim();
    return { shortSha, fullSha };
  } catch {
    return { shortSha: 'unknown', fullSha: 'unknown' };
  }
}

export default defineConfig(() => {
  const git = getGitInfo();
  const buildTime = new Date().toISOString();

  return {
    define: {
      __VITE_GIT_SHA__: JSON.stringify(git.shortSha),
      __VITE_GIT_FULL_SHA__: JSON.stringify(git.fullSha),
      __VITE_BUILD_TIME__: JSON.stringify(buildTime),
    },
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'copy-assets-and-version',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(import.meta.dirname, 'dist');
          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
          if (fs.existsSync(distDir)) {
            fs.writeFileSync(
              path.join(distDir, 'version.json'),
              JSON.stringify({ gitSha: git.shortSha, fullSha: git.fullSha, buildTime }, null, 2),
              'utf8',
            );
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
