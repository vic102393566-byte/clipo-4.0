"use client";

import { userMessage } from "@/lib/user-error";
import { useState } from "react";
import { GoogleDriveLogo } from "@phosphor-icons/react";

// "Importar do Google Drive": the official Google Picker, authorising only the
// chosen file (scope drive.file). The short-lived token goes once to /api/import,
// which copies the file into the member's cloud; nothing is downloaded by hand.
// Shown only when the owner configured the Picker (public browser key + app id).

const CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? "";
const PICKER_KEY = process.env.NEXT_PUBLIC_GOOGLE_PICKER_API_KEY ?? "";
const APP_ID = process.env.NEXT_PUBLIC_GOOGLE_APP_ID ?? "";
export const DRIVE_PICKER_READY = Boolean(CLIENT_ID && PICKER_KEY && APP_ID);

type GoogleGlobal = {
  accounts: { oauth2: { initTokenClient(o: { client_id: string; scope: string; callback: (r: { access_token?: string; error?: string }) => void; error_callback?: (e: { type?: string }) => void }): { requestAccessToken(o?: { prompt?: string }): void } } };
  picker: {
    PickerBuilder: new () => PickerBuilder;
    DocsView: new (viewId?: string) => { setIncludeFolders(v: boolean): unknown; setMimeTypes(m: string): unknown };
    ViewId: { DOCS_VIDEOS: string };
    Action: { PICKED: string; CANCEL: string };
  };
};
type PickerBuilder = {
  addView(v: unknown): PickerBuilder;
  setOAuthToken(t: string): PickerBuilder;
  setDeveloperKey(k: string): PickerBuilder;
  setAppId(a: string): PickerBuilder;
  setLocale(l: string): PickerBuilder;
  setCallback(cb: (d: { action: string; docs?: { id: string; name: string; mimeType: string }[] }) => void): PickerBuilder;
  build(): { setVisible(v: boolean): void };
};
/** window.google is also typed by the login button: read it through this local view */
const win = () => window as unknown as { google?: GoogleGlobal; gapi?: { load(name: string, cb: () => void): void } };

function loadScript(src: string) {
  return new Promise<void>((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) return resolve();
    const s = document.createElement("script");
    s.src = src;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("Não foi possível carregar o Google Drive. Verifique a conexão."));
    document.head.appendChild(s);
  });
}

async function googleReady(): Promise<GoogleGlobal> {
  await Promise.all([loadScript("https://accounts.google.com/gsi/client"), loadScript("https://apis.google.com/js/api.js")]);
  await new Promise<void>((resolve) => win().gapi!.load("picker", resolve));
  const g = win().google;
  if (!g?.picker || !g.accounts) throw new Error("Não foi possível abrir o Google Drive agora.");
  return g;
}

/** Asks Google for a token limited to the files the member picks, then opens the Picker. */
async function pickDriveVideo(): Promise<{ fileId: string; token: string; name: string } | null> {
  const g = await googleReady();
  const token = await new Promise<string>((resolve, reject) => {
    const client = g.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID,
      scope: "https://www.googleapis.com/auth/drive.file",
      callback: (r) => (r.access_token ? resolve(r.access_token) : reject(new Error("A autorização do Google Drive não foi concedida."))),
      error_callback: (e) => reject(new Error(e?.type === "popup_closed" ? "A janela do Google foi fechada antes de autorizar." : "A autorização do Google Drive não foi concedida.")),
    });
    client.requestAccessToken({ prompt: "" });
  });
  return new Promise((resolve) => {
    const view = new g.picker.DocsView(g.picker.ViewId.DOCS_VIDEOS);
    view.setIncludeFolders(true);
    const picker = new g.picker.PickerBuilder()
      .addView(view)
      .setOAuthToken(token)
      .setDeveloperKey(PICKER_KEY)
      .setAppId(APP_ID)
      .setLocale("pt-BR")
      .setCallback((d) => {
        if (d.action === g.picker.Action.PICKED && d.docs?.[0]) resolve({ fileId: d.docs[0].id, token, name: d.docs[0].name });
        else if (d.action === g.picker.Action.CANCEL) resolve(null);
      })
      .build();
    picker.setVisible(true);
  });
}

export function DriveImport({ disabled, onImport }: { disabled?: boolean; onImport: (drive: { fileId: string; token: string; name: string }) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!DRIVE_PICKER_READY) return null;
  return (
    <div className="mt-2 text-center">
      <button
        type="button"
        disabled={disabled || busy}
        className="btn btn-soft btn-sm rounded-full"
        onClick={async () => {
          setError(null);
          setBusy(true);
          try {
            const picked = await pickDriveVideo();
            if (picked) await onImport(picked);
          } catch (e) {
            setError(userMessage(e, "Não foi possível abrir o Google Drive."));
          } finally {
            setBusy(false);
          }
        }}
        data-testid="drive-import"
      >
        <GoogleDriveLogo className="size-4" /> {busy ? "Abrindo o Google Drive…" : "Importar do Google Drive"}
      </button>
      {error && <p className="mt-1 text-[11px] text-danger">{error}</p>}
    </div>
  );
}
