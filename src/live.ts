import type { CameraPose, Visitor, World } from './world.ts'
export function connect(
  world: World,
  onChange: (people: Visitor[], me: number) => void,
  shouldReload: () => boolean
) {
  let socket: WebSocket | undefined,
    id = 0,
    pose: CameraPose | undefined,
    backoff = 750
  let dirty = false,
    active = false
  function flush() {
    if (active && dirty && pose && socket?.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(pose))
      dirty = false
    }
  }
  function start() {
    socket = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/live')
    socket.onmessage = (ev) => {
      const msg = JSON.parse(ev.data)
      if (msg.type === 'reload' || (msg.type === 'hello' && msg.version !== world.scene.version)) {
        if (shouldReload()) location.reload()
        return
      }
      if (msg.type === 'hello') {
        backoff = 750
        id = msg.id
        active = true
        dirty = true
        flush()
      }
      if (msg.type === 'hello' || msg.type === 'people') onChange(msg.people, id)
    }
    socket.onclose = () => {
      active = false
      onChange([], 0)
      setTimeout(start, backoff)
      backoff = Math.min(12000, backoff * 1.8)
    }
  }
  if (world.host === 'live') {
    start()
    setInterval(flush, 135)
  }
  return (camera: CameraPose) => {
    pose = camera
    dirty = true
  }
}
