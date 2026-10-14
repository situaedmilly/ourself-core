
import os
import subprocess

def get_token():
    with open('/Users/millysituated/.hermes/.env', 'r') as f:
        for line in f:
            if line.startswith('TELEGRAM_BOT_TOKEN='):
                return line.strip().split('=', 1)[1]
    return None

def get_allowed_users():
    with open('/Users/millysituated/.hermes/.env', 'r') as f:
        for line in f:
            if line.startswith('TELEGRAM_ALLOWED_USERS='):
                return line.strip().split('=', 1)[1]
    return None

token = get_token()
users = get_allowed_users()

if not token:
    print("Token not found")
    exit(1)

# Construct the .env content for TelegramSELF
env_content = f"""TELEGRAMSELF_BOT_TOKEN={token}
TELEGRAMSELF_ALLOWED_USERS={users}
TELEGRAMSELF_BIND=127.0.0.1
TELEGRAMSELF_PORT=8788
TELEGRAMSELF_DATA_DIR=/home/selfadmin/TelegramSELF/var
"""

# Use SSH to write the file to SELFPI
cmd = 'ssh ourself-selfpi "cat > /home/selfadmin/TelegramSELF/.env"'
process = subprocess.Popen(cmd, shell=True, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
stdout, stderr = process.communicate(input=env_content)

if process.returncode == 0:
    print("Successfully wrote .env to SELFPI")
else:
    print(f"Error writing to SELFPI: {stderr}")
