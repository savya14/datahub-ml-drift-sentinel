import json
import os
import subprocess
import time
import urllib.request

def reset_and_verify():
    cache_path = os.path.join(os.path.dirname(os.path.dirname(__file__)), "data", "audit_cache.json")

    print("1. Killing any existing process on port 8000...")
    try:
        out = subprocess.check_output(["lsof", "-t", "-i:8000"]).decode().strip()
        if out:
            for pid in out.split():
                subprocess.run(["kill", "-9", pid], stderr=subprocess.DEVNULL)
    except Exception:
        pass

    time.sleep(1)

    print(f"2. Overwriting {cache_path} with {{}}...")
    with open(cache_path, "w") as f:
        json.dump({}, f)

    time.sleep(0.5)

    print("Starting backend server fresh...")
    env = os.environ.copy()
    env["DATAHUB_GMS_URL"] = "http://localhost:8080"
    
    proc = subprocess.Popen(
        [os.path.join(os.path.dirname(os.path.dirname(__file__)), "venv", "bin", "python"), "backend/main.py"],
        cwd=os.path.dirname(os.path.dirname(__file__)),
        env=env
    )
    
    # Wait for backend to be responsive
    print("3. Waiting for backend on http://localhost:8000/models...")
    for _ in range(15):
        time.sleep(1)
        try:
            req = urllib.request.urlopen("http://localhost:8000/models")
            if req.status == 200:
                data = json.loads(req.read().decode())
                all_null = all(m.get("last_audit") is None for m in data)
                print(f"Models response count: {len(data)}, all last_audit is None: {all_null}")
                if len(data) == 3 and all_null:
                    print("SUCCESS: Confirmed zero-state! All 3 models show last_audit: null")
                    return True
                else:
                    print(f"Data received: {data}")
        except Exception as e:
            pass

    raise RuntimeError("Failed to verify backend zero-state on http://localhost:8000/models")

if __name__ == "__main__":
    reset_and_verify()
