const api = {
  section: /^\s*\[\s*([^\]]*?)\s*\]\s*$/,
  param: /^\s*([\w@:._+\-/[\]]+)\s*(?:=\s*(.*?)\s*)?$/,
  comment: /^\s*[;#].*$/,
  line: /^\s*(.*?)\s*$/,
  blank: /^\s*$/,
  continuation: /\\[ \t]*$/,
  is_integer: /^-?\d+$/,
  is_float: /^-?\d+\.\d+$/,
  is_truth: /^(?:true|yes|ok|enabled|on|1)$/i,
  is_array: /(.+)\[\]$/,
}

export default api
export const blank = api.blank
export const comment = api.comment
export const continuation = api.continuation
export const is_array = api.is_array
export const is_float = api.is_float
export const is_integer = api.is_integer
export const is_truth = api.is_truth
export const line = api.line
export const param = api.param
export const section = api.section
