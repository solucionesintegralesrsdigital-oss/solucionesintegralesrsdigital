"use client";

import { useState } from "react";
import { useStore } from "@/lib/store";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  Settings,
  Key,
  FolderOpen,
  LogIn,
  FolderCheck,
  ExternalLink,
  AlertTriangle,
  Trash2,
  Loader2,
  CheckCircle2,
  Info,
} from "lucide-react";
import { toast } from "sonner";
import {
  requestAccessToken,
  getUserEmail,
  pickDriveFolder,
} from "@/lib/drive";

export function SettingsView() {
  const driveConfig = useStore((s) => s.driveConfig);
  const setDriveConfig = useStore((s) => s.setDriveConfig);
  const clearDriveConfig = useStore((s) => s.clearDriveConfig);
  const deleteAll = useStore((s) => s.deleteAll);
  const { user } = useAuth();
  const isAdmin = user?.role === "ADMINISTRADOR";

  const [clientId, setClientId] = useState(driveConfig.clientId);
  const [apiKey, setApiKey] = useState(driveConfig.apiKey);
  const [authenticating, setAuthenticating] = useState(false);
  const [pickingFolder, setPickingFolder] = useState(false);
  const [savingCreds, setSavingCreds] = useState(false);
  const [wiping, setWiping] = useState(false);

  async function handleSaveCreds() {
    if (!clientId.trim()) {
      toast.error("El Client ID es obligatorio");
      return;
    }
    setSavingCreds(true);
    const ok = await setDriveConfig({
      clientId: clientId.trim(),
      apiKey: apiKey.trim(),
      folderId: null,
      folderName: null,
      userEmail: null,
    });
    setSavingCreds(false);
    if (ok) {
      toast.success("Credenciales guardadas. Ahora conecta tu cuenta.");
    } else {
      toast.error("No se pudieron guardar las credenciales");
    }
  }

  async function handleConnect() {
    if (!clientId.trim()) {
      toast.error("Primero ingresa tu Client ID");
      return;
    }
    setAuthenticating(true);
    try {
      const token = await requestAccessToken(clientId.trim(), true);
      // getUserEmail ahora lanza Error si no puede obtener el email
      // (antes devolvía null silenciosamente y guardaba userEmail:null,
      //  lo que hacía que el aviso "Aún no has conectado" persistiera).
      const email = await getUserEmail(token);
      const ok = await setDriveConfig({ userEmail: email });
      if (!ok) {
        toast.error("No se pudo guardar la conexión");
        return;
      }
      toast.success("Cuenta de Google conectada", {
        description: email,
      });
    } catch (e: any) {
      console.error(e);
      toast.error("No se pudo conectar", {
        description: e?.message ?? "Error desconocido",
      });
    } finally {
      setAuthenticating(false);
    }
  }

  async function handlePickFolder() {
    if (!clientId.trim() || !apiKey.trim()) {
      toast.error("Necesitas Client ID y API Key");
      return;
    }
    setPickingFolder(true);
    try {
      const token = await requestAccessToken(clientId.trim(), false);
      const picked = await pickDriveFolder({
        apiKey: apiKey.trim(),
        clientId: clientId.trim(),
        accessToken: token,
      });
      if (picked) {
        const ok = await setDriveConfig({
          folderId: picked.id,
          folderName: picked.name,
        });
        if (!ok) {
          toast.error("No se pudo guardar la carpeta");
          return;
        }
        toast.success("Carpeta seleccionada", {
          description: picked.name,
        });
      }
    } catch (e: any) {
      console.error(e);
      toast.error("Error al seleccionar carpeta", {
        description: e?.message ?? "Error desconocido",
      });
    } finally {
      setPickingFolder(false);
    }
  }

  async function handleDisconnect() {
    const ok = await clearDriveConfig();
    if (!ok) {
      toast.error("No se pudo desconectar");
      return;
    }
    setClientId("");
    setApiKey("");
    toast.success("Configuración de Drive eliminada");
  }

  return (
    <div className="space-y-4">
      <header className="px-1">
        <h2 className="text-xl font-bold text-brand-ink">Ajustes</h2>
        <p className="text-sm text-muted-foreground mt-1">
          Configura <b>Google Drive</b> con las credenciales que usarán
          todos los usuarios (admin y gestores) para subir los PDFs. La
          carpeta de destino la elige el usuario al guardar cada formulario
          mediante el selector de Drive.
        </p>
      </header>

      {/* Instrucciones */}
      <Card className="p-4 bg-brand-gradient-soft border-[#7090D0]">
        <div className="flex items-start gap-3">
          <Info className="size-5 text-[#105090] shrink-0 mt-0.5" />
          <div className="text-sm space-y-2">
            <p className="font-semibold text-brand-ink">
              ¿Cómo obtener las credenciales de Google?
            </p>
            <ol className="list-decimal list-inside space-y-1 text-muted-foreground text-xs">
              <li>
                Entra a{" "}
                <a
                  href="https://console.cloud.google.com/"
                  target="_blank"
                  rel="noreferrer"
                  className="text-[#1050B0] underline inline-flex items-center gap-0.5"
                >
                  Google Cloud Console
                  <ExternalLink className="size-3" />
                </a>
              </li>
              <li>Crea o selecciona un proyecto</li>
              <li>
                Habilita <b>Google Drive API</b> y <b>Google Picker API</b>
              </li>
              <li>
                Crea credenciales OAuth 2.0 (tipo <b>Web application</b>)
              </li>
              <li>
                En <b>Authorized JavaScript origins</b> agrega el origen de
                esta app (la URL que ves en el navegador)
              </li>
              <li>Crea también una <b>API Key</b> y restríngela a Drive API</li>
              <li>Copia aquí el <b>Client ID</b> y el <b>API Key</b></li>
            </ol>
          </div>
        </div>
      </Card>

      {/* Aviso de configuración global */}
      <Card className="p-4 bg-amber-50 border-amber-300">
        <div className="flex items-start gap-2">
          <AlertTriangle className="size-5 text-amber-700 shrink-0 mt-0.5" />
          <div className="text-sm text-amber-900">
            <p className="font-semibold">Credenciales compartidas por todos los usuarios</p>
            <p className="text-xs mt-1">
              El <b>Client ID</b> y la <b>API Key</b> configurados aquí los
              usan <b>todos los usuarios</b> (administradores y gestores)
              para subir los PDFs a Drive. Al cambiarlos, afectas a todos.
              Los gestores no pueden modificarlos, solo usarlos. La carpeta
              de destino se elige al guardar cada formulario.
            </p>
          </div>
        </div>
      </Card>

      {/* Credenciales */}
      <Card className="p-4 space-y-3">
        <div className="flex items-center gap-2">
          <Key className="size-4 text-[#105090]" />
          <h3 className="font-semibold">Credenciales de Google</h3>
        </div>

        <div className="space-y-2">
          <Label htmlFor="client-id">OAuth Client ID</Label>
          <Input
            id="client-id"
            value={clientId}
            onChange={(e) => setClientId(e.target.value)}
            placeholder="xxxxx.apps.googleusercontent.com"
            type="text"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="api-key">API Key</Label>
          <Input
            id="api-key"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder="AIza…"
            type="text"
          />
        </div>

        <Button
          onClick={handleSaveCreds}
          variant="outline"
          className="w-full"
          disabled={savingCreds}
        >
          {savingCreds ? (
            <Loader2 className="size-4 animate-spin" />
          ) : null}
          {savingCreds ? "Guardando…" : "Guardar credenciales"}
        </Button>
      </Card>

      {/* Conexión */}
      <Card className="p-4 space-y-3">
        <div className="flex items-center gap-2">
          <LogIn className="size-4 text-[#105090]" />
          <h3 className="font-semibold">Cuenta de Google</h3>
        </div>

        {driveConfig.userEmail ? (
          <div className="rounded-lg bg-green-50 border border-green-200 p-3 flex items-start gap-2">
            <CheckCircle2 className="size-4 text-green-700 shrink-0 mt-0.5" />
            <div className="text-xs">
              <p className="font-semibold text-green-900">Conectado</p>
              <p className="text-green-800">{driveConfig.userEmail}</p>
            </div>
          </div>
        ) : (
          <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 flex items-start gap-2">
            <AlertTriangle className="size-4 text-amber-700 shrink-0 mt-0.5" />
            <p className="text-xs text-amber-900">
              Aún no has conectado tu cuenta. Necesario para subir archivos a
              Drive.
            </p>
          </div>
        )}

        <div className="flex gap-2">
          <Button
            onClick={handleConnect}
            disabled={authenticating || !clientId.trim()}
            className="flex-1 bg-brand-gradient text-white"
          >
            {authenticating ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <LogIn className="size-4" />
            )}
            {driveConfig.userEmail ? "Reconectar" : "Conectar cuenta"}
          </Button>
          {driveConfig.userEmail && (
            <Button onClick={handleDisconnect} variant="outline">
              Desconectar
            </Button>
          )}
        </div>
      </Card>

      {/* Carpeta destino (opcional — el usuario elige la carpeta al guardar) */}
      <Card className="p-4 space-y-3">
        <div className="flex items-center gap-2">
          <FolderOpen className="size-4 text-[#105090]" />
          <h3 className="font-semibold">Carpeta de destino (opcional)</h3>
        </div>

        <p className="text-xs text-muted-foreground">
          Esta carpeta es solo una <b>referencia visual</b>. Al guardar un
          formulario, el sistema abre el selector de Google Drive para que
          el usuario (admin o gestor) elija en qué carpeta guardar el PDF.
        </p>

        {driveConfig.folderName ? (
          <div className="rounded-lg bg-green-50 border border-green-200 p-3 flex items-start gap-2">
            <FolderCheck className="size-4 text-green-700 shrink-0 mt-0.5" />
            <div className="text-xs">
              <p className="font-semibold text-green-900">Carpeta preferida</p>
              <p className="text-green-800 truncate">{driveConfig.folderName}</p>
            </div>
          </div>
        ) : (
          <div className="rounded-lg bg-blue-50 border border-blue-200 p-3 flex items-start gap-2">
            <Info className="size-4 text-blue-700 shrink-0 mt-0.5" />
            <p className="text-xs text-blue-900">
              No hay carpeta preferida. Al guardar un formulario, el usuario
              elegirá la carpeta en el momento.
            </p>
          </div>
        )}

        <Button
          onClick={handlePickFolder}
          disabled={
            pickingFolder ||
            !clientId.trim() ||
            !apiKey.trim()
          }
          variant="outline"
          className="w-full"
        >
          {pickingFolder ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <FolderOpen className="size-4" />
          )}
          {driveConfig.folderName ? "Cambiar carpeta preferida" : "Elegir carpeta preferida"}
        </Button>
      </Card>

      {/* Datos de la app — solo ADMIN puede borrar todo (datos compartidos) */}
      {isAdmin && (
        <Card className="p-4 space-y-3 border-destructive/30">
          <div className="flex items-center gap-2">
            <Settings className="size-4 text-destructive" />
            <h3 className="font-semibold">Zona avanzada</h3>
          </div>
          <p className="text-xs text-muted-foreground">
            <b>¡Atención!</b> Las empresas, actividades, plantillas y envíos
            son <b>compartidos por todos los usuarios</b>. Al borrar, se
            eliminan para todos. Solo la configuración de Drive que se borra
            es la tuya.
          </p>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="outline" className="w-full text-destructive">
                <Trash2 className="size-4" />
                Borrar todos los datos
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  ¿Borrar todos los datos globales?
                </AlertDialogTitle>
                <AlertDialogDescription>
                  Se eliminarán <b>todas</b> las empresas, actividades,
                  plantillas y envíos del sistema (visibles para todos los
                  usuarios), además de tu configuración de Drive. Esta
                  acción no se puede deshacer y afectará a todos los
                  usuarios.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancelar</AlertDialogCancel>
                <AlertDialogAction
                  onClick={async () => {
                    setWiping(true);
                    const ok = await deleteAll();
                    setWiping(false);
                    if (ok) {
                      setClientId("");
                      setApiKey("");
                      toast.success("Todos los datos fueron borrados");
                    } else {
                      toast.error(
                        "No se pudieron borrar los datos (¿tu rol es administrador?)"
                      );
                    }
                  }}
                  className="bg-destructive text-white hover:bg-destructive/90"
                >
                  {wiping ? "Borrando…" : "Borrar todo"}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </Card>
      )}

      <p className="text-center text-xs text-muted-foreground pt-2 pb-4">
        R&S DIGITAL · v1.4 · Empresas, actividades, plantillas y formularios
        son compartidos por todos los usuarios. Las credenciales de Google
        Drive también son globales (solo el admin las modifica). Al guardar
        un PDF, el usuario elige la carpeta de destino.
      </p>
    </div>
  );
}
