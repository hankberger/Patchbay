import { Vector3 } from 'three'
import type { PerspectiveCamera } from 'three'

// The ruler is a transparent, switchable UI canvas. Nothing here enters the 3D scene.
export function drawGuide(canvas: HTMLCanvasElement, camera: PerspectiveCamera, target: Vector3) {
  const ctx = canvas.getContext('2d')!
  const w = canvas.clientWidth,
    h = canvas.clientHeight
  if (!w || !h) return
  const pr = canvas.width / w
  ctx.setTransform(pr, 0, 0, pr, 0, 0)
  ctx.clearRect(0, 0, w, h)
  const d = target.distanceTo(camera.position)
  const base = Math.pow(10, Math.floor(Math.log10(d / 12)))
  const step = d / base > 65 ? base * 5 : d / base > 26 ? base * 2 : base
  const point = new Vector3()
  const centerX = Math.round(target.x / step),
    centerZ = Math.round(target.z / step)
  const horizon = Math.abs(camera.position.y) / d
  if (horizon > 0.002 && Math.abs(target.y) < d * 4) {
    const radius = Math.ceil(Math.min(90, (d / step) * 2.25))
    ctx.fillStyle = 'white'
    for (let i = -radius; i <= radius; i++)
      for (let j = -radius; j <= radius; j++) {
        const a = i + centerX,
          b = j + centerZ
        point.set(a * step, 0, b * step)
        const dist = point.distanceTo(camera.position) / d
        if (dist > 2.6) continue
        point.project(camera)
        if (point.z > 1 || point.z < -1 || Math.abs(point.x) > 1 || Math.abs(point.y) > 1) continue
        const x = ((point.x + 1) * w) / 2,
          y = ((1 - point.y) * h) / 2
        const alpha = Math.min(1, (2.6 - dist) / 1.4, horizon * 7)
        const major = !(a % 5) && !(b % 5)
        ctx.globalAlpha = Math.min(0.5, ((major ? 0.38 : 0.23) * alpha) / Math.max(dist, 0.65))
        const size = Math.max(0.85, Math.min(2.15, (major ? 1.85 : 1.28) / dist))
        ctx.beginPath()
        ctx.arc(x, y, size / 2, 0, Math.PI * 2)
        ctx.fill()
      }
    // Lines meet at the actual origin, even after panning and changing the ruler spacing.
    for (const axis of ['x', 'z'] as const) {
      const center = axis === 'x' ? centerX : centerZ
      const a = (center - radius) * step,
        b = (center + radius) * step
      const v = new Vector3()
      ctx.lineWidth = 0.9
      for (let i = 0; i < 160; i++) {
        const t1 = a + ((b - a) * i) / 160,
          t2 = a + ((b - a) * (i + 1)) / 160
        point.set(0, 0, 0)[axis] = t1
        v.set(0, 0, 0)[axis] = t2
        const dist = point.distanceTo(target) / d
        if (dist > 1.75) continue
        point.project(camera)
        v.project(camera)
        if (point.z < -1 || point.z > 1 || v.z < -1 || v.z > 1) continue
        ctx.globalAlpha = 0.17 * Math.pow(1 - dist / 1.75, 2) * Math.min(1, horizon * 10)
        ctx.strokeStyle = 'white'
        ctx.beginPath()
        ctx.moveTo(((1 + point.x) * w) / 2, ((1 - point.y) * h) / 2)
        ctx.lineTo(((1 + v.x) * w) / 2, ((1 - v.y) * h) / 2)
        ctx.stroke()
      }
    }
  }
  ctx.globalAlpha = 0.8
  ctx.strokeStyle = '#fff'
  ctx.lineWidth = 1.2
  ctx.beginPath()
  ctx.arc(w / 2, h / 2, 4, 0, Math.PI * 2)
  ctx.stroke()
  ctx.globalAlpha = 1
}
