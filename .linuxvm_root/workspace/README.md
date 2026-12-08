# LinuxVM Editable Workspace (/workspace)

Welcome to your internet-accessible, self-serving Linux virtual machine workspace.

## Core System Paths
- /workspace/self_ui.json         Live Studio UI definition (editable by User, AI, MCP, or GitHub)
- /workspace/www/index.html       Self-served live web root (accessible at /serve/index.html)
- /etc/gas/state_space.json       Generative Address System (GAS) active mount graph
- /etc/gas/registry.json          Ontological App Registry mirror
- /mnt/gas/<domain>/<app>/        Mounted ontological app manifests (self-served at /gas/<domain>/<app>)

## AutoMind Quickstart
Clone zjunlp/AutoMind directly inside this real Linux VM:
  git clone --depth 1 https://github.com/zjunlp/AutoMind.git /workspace/AutoMind
  ls -la /workspace/AutoMind
  python3 /workspace/automind_runner.py
