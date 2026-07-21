import { constants as fs_const } from "node:fs"
const api = {}


const translationTable = {}

api.cont = 900
api.stop = 901
api.deny = 902
api.denysoft = 903
api.denydisconnect = 904
api.disconnect = 905
api.ok = 906
api.next_hook = 907
api.delay = 908
api.denysoftdisconnect = 909
api.write_excl =
  fs_const.O_CREAT | fs_const.O_TRUNC | fs_const.O_WRONLY | fs_const.O_EXCL

api.import = function (object) {
  for (const k in api) {
    if (['import', 'translate', 'connection'].includes(k)) continue
    if (Object.prototype.hasOwnProperty.call(api, k)) {
      object[k.toUpperCase()] = api[k]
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
    PAUSE_SMTP: 5,
    PAUSE_DATA: 6,
    DISCONNECTING: 99,
    DISCONNECTED: 100,
  },
}

for (const state of Object.keys(api.connection.state)) {
  api.connection.state[`STATE_${state}`] = api.connection.state[state]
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
export const next_hook = api.next_hook
export const ok = api.ok
export const stop = api.stop
export const translate = api.translate
export const write_excl = api.write_excl
