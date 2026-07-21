import Header from "./lib/header"
import Body from "./lib/body"
import AttachmentStream from "./lib/attachment-stream"
import MessageStream from '@tarakamail/message-stream'

const api: any = {}
const stream: any = MessageStream


api.Header = Header
api.Body = Body
api.stream = stream
const createAttachmentStream = (header): any => new AttachmentStream(header)
api.createAttachmentStream = createAttachmentStream

export default api
export { Body, Header, createAttachmentStream, stream }
