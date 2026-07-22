import { constants as fsConst } from "node:fs"
const api = {}


const translationTable = {}

api.cont = 900
api.stop = 901
api.deny = 902
api.denysoft = 903
api.denydisconnect = 904
api.disconnect = 905
api.ok = 906
api.nextHook = 907
api.delay = 908
api.denysoftdisconnect = 909
api.writeExcl =
  fsConst.O_CREAT | fsConst.O_TRUNC | fsConst.O_WRONLY | fsConst.O_EXCL

api.import = function (object) {
  for (const k in api) {
    if (['import', 'translate', 'connection'].includes(k)) continue
    if (Object.prototype.hasOwnProperty.call(api, k)) {
      object[k !== k.toLowerCase() && k !== k.toUpperCase() ? k : k.toUpperCase()] = api[k]
    }
  }
}

api.translate = function (value) {
  if (Object.keys(translationTable).length === 0) {
    for (const k in api) {
      if (typeof api[k] === 'number') {
        translationTable[api[k]] = k.toUpperCase()
      }
    }
  }

  return translationTable[value] || 'UNKNOWN'
}

api.import(api)

api.connection = {
  state: {
    CMD: 1,
    LOOP: 2,
    DATA: 3,
    PAUSE: 4,
    pauseSmtp: 5,
    pauseData: 6,
    DISCONNECTING: 99,
    DISCONNECTED: 100,
  },
}

for (const state of Object.keys(api.connection.state)) {
  api.connection.state[`state${state[0].toUpperCase() + state.slice(1).toLowerCase()}`] = api.connection.state[state]
}

export default api
export const connection = api.connection
export const cont = api.cont
export const delay = api.delay
export const deny = api.deny
export const denydisconnect = api.denydisconnect
export const denysoft = api.denysoft
export const denysoftdisconnect = api.denysoftdisconnect
export const disconnect = api.disconnect
const import_ = api.import
export { import_ as import }
export const nextHook = api.nextHook
export const ok = api.ok
export const stop = api.stop
export const translate = api.translate
export const writeExcl = api.writeExcl
