#!/bin/zsh
cd "${0:A:h}"
if command -v node >/dev/null 2>&1; then
  (sleep 1; open http://localhost:8094) &
  node serve.cjs
elif command -v python3 >/dev/null 2>&1; then
  (sleep 1; open http://localhost:8094) &
  python3 -m http.server 8094 --bind 127.0.0.1
else
  echo 'Install Node.js from https://nodejs.org then try again.'
  read '?Press Enter to close.'
fi
