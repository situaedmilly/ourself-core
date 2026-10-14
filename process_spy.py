import subprocess
import json
import re

files_list = "spy_source_files_filtered.txt"
with open(files_list, 'r') as f:
    files = [line.strip() for line in f]

manifest = []

# Refined patterns:
# SPY: Word boundary
# REE: Word boundary or REEfrequency
# RF: Word boundary, NOT preceded by '-'
# Market terms: As requested
patterns = [
    (r"\bSPY\b", "SPY Symbol/Reference"),
    (r"\bREE\b|REEfrequency", "REE Matter"),
    (r"(?<!-) \bRF\b", "RF Level"),
    (r"topology|gamma wall|max pain", "Market Topology")
]

for file_path in files:
    try:
        with open(file_path, 'r', encoding='utf-8', errors='ignore') as f:
            for line_num, line in enumerate(f, 1):
                line = line.strip()
                for pattern, label in patterns:
                    if re.search(pattern, line, re.IGNORECASE):
                        # Determine type
                        match_type = "documentation claim"
                        if "=" in line:
                            left_side = line.split("=")[0].strip()
                            if left_side.isupper() or left_side.startswith(("const", "let", "var", "SET")):
                                match_type = "constant"
                            else:
                                match_type = "variable"
                        elif "if" in line or "while" in line or "switch" in line:
                            match_type = "logic check"
                        elif "#" in line or "//" in line or "'''" in line or '"""' in line:
                            match_type = "documentation claim"
                        
                        manifest.append({
                            "file": file_path,
                            "line": line_num,
                            "content": line,
                            "label": label,
                            "type": match_type
                        })
    except Exception as e:
        pass

print(json.dumps(manifest, indent=2))
