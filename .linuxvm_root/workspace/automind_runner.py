#!/usr/bin/env python3
"""LinuxVM AutoMind Environment Diagnostic & Starter Harness."""
import json
import os
import platform
import sys

workspace = os.path.dirname(os.path.abspath(__file__))
automind_dir = os.path.join(workspace, "AutoMind")

report = {
    "python_version": sys.version.split()[0],
    "platform": platform.platform(),
    "workspace_dir": workspace,
    "automind_repo_present": os.path.isdir(automind_dir),
    "automind_files": sorted(os.listdir(automind_dir))[:15] if os.path.isdir(automind_dir) else [],
}

print("LinuxVM AutoMind Runtime Check")
print("-" * 40)
print(json.dumps(report, indent=2))
if not report["automind_repo_present"]:
    print("\nTip: Run 'git clone --depth 1 https://github.com/zjunlp/AutoMind.git /workspace/AutoMind' to install AutoMind.")
