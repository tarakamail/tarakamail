import Header from "./header"
import Body from "./body"
import AttachmentStream from "./attachment-stream"
import MessageStream from '@tarakamail/core/stream'

const api: any = {}
const stream: any = MessageStream


api.Header = Header
api.Body = Body
api.stream = stream
const createAttachmentStream = (header): any => new AttachmentStream(header)
api.createAttachmentStream = createAttachmentStream

export default api
export { Body, Header, createAttachmentStream, stream }
