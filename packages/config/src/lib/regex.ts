const api = {
  section: /^\s*\[\s*([^\]]*?)\s*\]\s*$/,
  param: /^\s*([\w@:._+\-/[\]]+)\s*(?:=\s*(.*?)\s*)?$/,
  comment: /^\s*[;#].*$/,
  line: /^\s*(.*?)\s*$/,
  blank: /^\s*$/,
  continuation: /\\[ \t]*$/,
  isInteger: /^-?\d+$/,
  isFloat: /^-?\d+\.\d+$/,
  isTruth: /^(?:true|yes|ok|enabled|on|1)$/i,
  isArray: /(.+)\[\]$/,
}

export default api
export const blank = api.blank
export const comment = api.comment
export const continuation = api.continuation
export const isArray = api.isArray
export const isFloat = api.isFloat
export const isInteger = api.isInteger
export const isTruth = api.isTruth
export const line = api.line
export const param = api.param
export const section = api.section
