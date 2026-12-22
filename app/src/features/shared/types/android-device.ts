/** Contrato da ferramenta Celular Android (preload `window.felixo.androidDevice`). */

export type AndroidDeviceState = 'ready' | 'unauthorized' | 'offline' | 'no-permissions' | 'other'

export type AndroidDevice = { serial: string; state: AndroidDeviceState; model: string }

export type AndroidStatusResult =
  | { ok: true; platform: string; adb: boolean; scrcpy: boolean; devices: AndroidDevice[] }
  | { ok: false; message: string }

export type AndroidActionResult = { ok: boolean; message: string }

export type AndroidDeviceBridge = {
  status: () => Promise<AndroidStatusResult>
  mirror: (params: { serial: string }) => Promise<AndroidActionResult>
  screenshot: (params: { serial: string }) => Promise<AndroidActionResult>
}
