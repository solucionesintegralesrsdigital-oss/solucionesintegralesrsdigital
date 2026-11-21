#!/bin/bash
# Prueba e2e de la API de carpetas contra el dev server real.
# Crea su propio usuario ADMINISTRADOR (limpiar plantillas exige admin)
# y deja los datos como estaban al terminar.
set -u
B=http://localhost:3000/api/data
CJ=/tmp/cookies-folders-test.txt
rm -f $CJ
curl -s -c $CJ -X POST http://localhost:3000/api/auth/register -H "Content-Type: application/json" \
  -d '{"username":"test_folders_admin","fullName":"Test Folders Admin","email":"testfoldersadmin@test.com","password":"Test1234!","role":"ADMINISTRADOR"}' > /dev/null
curl -s -c $CJ -X POST http://localhost:3000/api/auth/login -H "Content-Type: application/json" \
  -d '{"username":"test_folders_admin","password":"Test1234!"}' > /dev/null
C="-b $CJ"

pass=0; fail=0
check() { # $1 desc, $2 expr result (0 ok / 1 fail)
  if [ "$2" -eq 0 ]; then echo "OK   — $1"; pass=$((pass+1)); else echo "FALLO — $1"; fail=$((fail+1)); fi
}

# 1) Seed de las 4 carpetas SG-SST
seed=$(curl -s $C $B | python3 -c "
import json,sys
d=json.load(sys.stdin)['data']
names=[f['name'] for f in d['folders']]
want=['Comités SG-SST','Gestión de Formación SG-SST','Inspecciones SG-SST','Inducciones SG-SST']
print('PASS' if all(w in names for w in want) else 'FAIL', json.dumps({'ids':{f['name']:f['id'] for f in d['folders']}}))
")
echo "$seed" | head -c 6 | grep -q PASS; check "Seed: 4 carpetas SG-SST presentes" $?
ids=$(echo "$seed" | sed 's/^PASS //;s/^FAIL //' | python3 -c "import json,sys; d=json.load(sys.stdin)['ids']; print(d['Comités SG-SST'], d['Gestión de Formación SG-SST'])")
comites=$(echo $ids | cut -d' ' -f1)

# 2) Crear carpeta nueva
created=$(curl -s $C -X POST $B/folders -H "Content-Type: application/json" -d '{"name":"Carpeta Test E2E"}')
echo "$created" | grep -q '"ok":true'; check "POST folders: crear carpeta" $?
testid=$(echo "$created" | python3 -c "import json,sys; print(json.load(sys.stdin)['data']['id'])")

# 2b) Duplicado → 409
dup=$(curl -s -o /dev/null -w "%{http_code}" $C -X POST $B/folders -H "Content-Type: application/json" -d '{"name":"Carpeta Test E2E"}')
[ "$dup" = "409" ]; check "POST folders duplicado → 409" $?

# 3) Renombrar carpeta VACÍA → 200
ren=$(curl -s -o /dev/null -w "%{http_code}" $C -X PATCH $B/folders/$testid -H "Content-Type: application/json" -d '{"name":"Carpeta Test Renombrada"}')
[ "$ren" = "200" ]; check "PATCH carpeta vacía → 200" $?

# 4) Crear plantilla DENTRO de Comités SG-SST (folderId)
tpl=$(curl -s $C -X POST $B/templates -H "Content-Type: application/json" -d "{\"name\":\"Plantilla Test Carpetas\",\"description\":\"e2e\",\"icon\":\"file-text\",\"fileName\":\"t.txt\",\"fileDataUrl\":\"data:text/plain;base64,SG9sYQ==\",\"fileSize\":4,\"mimeType\":\"text/plain\",\"folderId\":\"$comites\",\"fields\":[{\"id\":\"f1\",\"type\":\"text\",\"label\":\"Campo 1\"}]}")
echo "$tpl" | grep -q '"ok":true'; check "POST templates con folderId" $?
tplid=$(echo "$tpl" | python3 -c "import json,sys; print(json.load(sys.stdin)['data']['id'])")
echo "$tpl" | grep -q "\"folderId\":\"$comites\""; check "Respuesta incluye folderId de la carpeta" $?

# 5) Modificar carpeta con plantilla → 409 (solo si está vacía)
lock=$(curl -s -o /dev/null -w "%{http_code}" $C -X PATCH $B/folders/$comites -H "Content-Type: application/json" -d '{"name":"X"}')
[ "$lock" = "409" ]; check "PATCH carpeta con plantilla → 409" $?

# 6) Eliminar carpeta con plantilla → 409
lockd=$(curl -s -o /dev/null -w "%{http_code}" $C -X DELETE $B/folders/$comites)
[ "$lockd" = "409" ]; check "DELETE carpeta con plantilla → 409" $?

# 7) Submission hereda folderId de la plantilla
sub=$(curl -s $C -X POST $B/submissions -H "Content-Type: application/json" -d "{\"templateId\":\"$tplid\",\"templateName\":\"Plantilla Test Carpetas\",\"data\":{}}")
echo "$sub" | grep -q "\"folderId\":\"$comites\""; check "POST submissions hereda folderId" $?
subid=$(echo "$sub" | python3 -c "import json,sys; print(json.load(sys.stdin)['data']['id'])")

# 8) Mover plantilla a carpeta nueva (PATCH folderId) y carpetas quedan correctas
mv=$(curl -s $C -X PATCH $B/templates/$tplid -H "Content-Type: application/json" -d "{\"folderId\":\"$testid\"}")
echo "$mv" | grep -q "\"folderId\":\"$testid\""; check "PATCH templates cambia folderId" $?

# 9) Ahora Comités sigue con la submission → sigue bloqueada; testid tiene la plantilla
lock2=$(curl -s -o /dev/null -w "%{http_code}" $C -X DELETE $B/folders/$testid)
[ "$lock2" = "409" ]; check "DELETE carpeta con plantilla movida → 409" $?

# 10) La submission heredó Comités (se creó con la plantilla allí):
#     Comités sigue bloqueada aunque su plantilla se haya movido.
lock3=$(curl -s -o /dev/null -w "%{http_code}" $C -X PATCH $B/folders/$comites -H "Content-Type: application/json" -d '{"name":"X2"}')
[ "$lock3" = "409" ]; check "PATCH Comités con submission heredada → 409" $?

# 10b) Crear una plantilla DIRECTAMENTE en testid (sin submission) y comprobar bloqueo
tpl2=$(curl -s $C -X POST $B/templates -H "Content-Type: application/json" -d "{\"name\":\"Plantilla Test Carpetas 2\",\"description\":\"e2e\",\"icon\":\"file-text\",\"fileName\":\"t2.txt\",\"fileDataUrl\":\"data:text/plain;base64,SG9sYQ==\",\"fileSize\":4,\"mimeType\":\"text/plain\",\"folderId\":\"$testid\",\"fields\":[{\"id\":\"f1\",\"type\":\"text\",\"label\":\"Campo 1\"}]}")
tpl2id=$(echo "$tpl2" | python3 -c "import json,sys; print(json.load(sys.stdin)['data']['id'])")
lock4=$(curl -s -o /dev/null -w "%{http_code}" $C -X PATCH $B/folders/$testid -H "Content-Type: application/json" -d '{"name":"Carpeta Test Renombrada 2"}')
[ "$lock4" = "409" ]; check "PATCH carpeta con plantilla (sin submission) → 409" $?

# 11) Limpiar: borrar submission y plantillas de prueba, luego la carpeta testid queda vacía y se puede eliminar
curl -s $C -X DELETE $B/submissions/$subid > /dev/null
curl -s $C -X DELETE $B/templates/$tplid > /dev/null
curl -s $C -X DELETE $B/templates/$tpl2id > /dev/null
delf=$(curl -s -o /dev/null -w "%{http_code}" $C -X DELETE $B/folders/$testid)
[ "$delf" = "200" ]; check "DELETE carpeta vacía → 200" $?

# 12) Las 4 carpetas base siguen existiendo tras todas las operaciones
seed2=$(curl -s $C $B | python3 -c "
import json,sys
names=[f['name'] for f in json.load(sys.stdin)['data']['folders']]
want=['Comités SG-SST','Gestión de Formación SG-SST','Inspecciones SG-SST','Inducciones SG-SST']
print('PASS' if all(w in names for w in want) else 'FAIL')")
echo "$seed2" | grep -q PASS; check "Las 4 carpetas base persisten al final" $?

echo "=== $pass OK, $fail FALLO ==="
