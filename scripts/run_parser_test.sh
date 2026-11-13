#!/bin/bash
# Compila template-parser.ts (y sus dependencias locales) a JS en /tmp y
# ejecuta el test de integración del bloque Asistencia.
set -e
cd /home/z/my-project

rm -rf /tmp/parser_build
mkdir -p /tmp/parser_build

npx tsc src/lib/template-parser.ts src/lib/types.ts \
  --outDir /tmp/parser_build \
  --module commonjs --target es2020 --moduleResolution node \
  --skipLibCheck --esModuleInterop --downlevelIteration \
  --lib es2020,dom

echo "=== Compilación OK ==="

# Crear stubs de dependencias externas que el parser importa dinámicamente
node scripts/test_parser_asistencia.js
