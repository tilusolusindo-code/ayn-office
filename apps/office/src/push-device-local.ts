export const pushDeviceKey='ayn-push-demo-device'

export function clearPushDemoDevice() {
  try {sessionStorage.removeItem(pushDeviceKey)} catch { /* storage may be unavailable */ }
}
