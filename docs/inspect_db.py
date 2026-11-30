import sqlite3

def check_db(path):
    print(f"=== DB: {path} ===")
    try:
        conn = sqlite3.connect(path)
        cur = conn.cursor()
        tables = cur.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
        for t in tables:
            tname = t[0]
            print(f"Table: {tname}")
            cols = cur.execute(f"PRAGMA table_info({tname})").fetchall()
            for c in cols:
                print(f"   - {c[1]} ({c[2]})")
            cnt = cur.execute(f"SELECT count(*) FROM {tname}").fetchone()[0]
            print(f"   Total rows: {cnt}")
        conn.close()
    except Exception as e:
        print(f"Error: {e}")

check_db(r"C:\Users\user\AppData\Local\MiniPC_Gateway\token_consumption.db")
check_db(r"C:\Users\user\hub_telemetry.db")
