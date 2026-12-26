export function cleanMessages(data, def) {
  if (
    !Array.isArray(data.messages) ||
    !data.messages.length ||
    data.messages.length > 32 ||
    !data.messages.every(validMessage)
  )
    return error(400, { error: '消息格式或长度不符合要求' })
  const pics = data.messages.flatMap((m) =>
    Array.isArray(m.content) ? m.content.filter((o) => o.type === 'image_url') : [],
  )
  if ((pics.length && !def.vision) || pics.length > 6)
    return error(422, { error: '模型不支持图片或已超过六张' })
  if (
    data.messages.reduce(
      (n, m) =>
        n +
        (typeof m.content === 'string'
          ? m.content.length
          : m.content.reduce((n, x) => n + (x.text?.length || 0), 0)),
      0,
    ) > 52000
  )
    return error(413, { error: '上下文太长' })
  const messages = data.messages.map(({ role, content }) => ({
    role,
    content:
      typeof content === 'string'
        ? content
        : content.map((o) =>
            o.type === 'text'
              ? { type: 'text', text: o.text }
              : { type: 'image_url', image_url: { url: o.image_url.url } },
          ),
  }))

  return { messages }
}
function error(status, { error }) {
  return { status, error }
}
function validMessage(m) {
  if (!m || !['user', 'assistant', 'system'].includes(m.role)) return false
  if (typeof m.content === 'string') return m.content.length <= 48000
  return (
    m.role === 'user' &&
    Array.isArray(m.content) &&
    m.content.length <= 7 &&
    m.content.every((o) =>
      o?.type === 'text'
        ? typeof o.text === 'string' && o.text.length <= 48000
        : o?.type === 'image_url' &&
          typeof o.image_url?.url === 'string' &&
          /^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/=]+$/.test(o.image_url.url),
    )
  )
}
