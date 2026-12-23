<script setup lang="ts">
import { ref, onMounted, onUnmounted, watch } from 'vue'
const props = defineProps<{ theme: string }>()
const canvas = ref<HTMLCanvasElement>()
// A deterministic paper landscape. Generate it locally to keep the editor offline.
function paint() {
  const el = canvas.value!
  const w = el.clientWidth,
    h = el.clientHeight
  if (!w || !h) return
  const scale = Math.min(devicePixelRatio, 2)
  el.width = w * scale
  el.height = h * scale
  const ctx = el.getContext('2d')!
  ctx.scale(scale, scale)
  let seed = 429
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  const colors =
    props.theme === 'dusk'
      ? [
          '#cacce2',
          '#fbd7cc',
          '#f99071',
          '#cabcca',
          '#a69db9',
          '#7c7e9a',
          '#515c78',
          '#363d55',
          '#212c40',
        ]
      : props.theme === 'forest'
        ? [
            '#e0ebdb',
            '#f9f0cd',
            '#fabf60',
            '#c5d4bb',
            '#a5bfac',
            '#7a9e92',
            '#50786f',
            '#345f57',
            '#183c38',
          ]
        : [
            '#f2e6cb',
            '#ffedca',
            '#e57545',
            '#d9ccb4',
            '#b3c1b6',
            '#8aa9a6',
            '#548088',
            '#315f67',
            '#163e46',
          ]
  const sky = ctx.createLinearGradient(0, 0, 0, h)
  sky.addColorStop(0, colors[0])
  sky.addColorStop(0.75, colors[1])
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, w, h)
  const tall = props.theme === 'lake' && w < h * 1.75
  const sunX = w * (tall ? 0.635 : 0.66),
    sunY = h * (tall ? 0.295 : 0.343),
    r = tall ? Math.min(h * 0.127, w * 0.15) : h * 0.161
  ctx.fillStyle = colors[2]
  ctx.beginPath()
  ctx.arc(sunX, sunY, r, 0, Math.PI * 2)
  ctx.fill()
  for (let i = 0; i < 55; i++) {
    const x = random() * w,
      y = h * (random() * 0.42 + 0.06)
    ctx.fillStyle = 'rgba(255,250,225,' + random() * 0.44 + ')'
    ctx.beginPath()
    ctx.ellipse(x, y, random() * w * 0.13, random() * 1.4, 0, 0, 2 * Math.PI)
    ctx.fill()
  }
  function tree(x: number, y: number, size: number) {
    ctx.beginPath()
    ctx.moveTo(x, y - size)
    for (const side of [1, -1]) {
      for (let i = 1; i <= 9; i++) {
        const d = i / 10
        ctx.lineTo(x + side * size * (0.045 + 0.095 * d) * (0.5 + random() * 0.75), y - size * (1 - d))
        ctx.lineTo(x + side * size * 0.025, y - size * (1 - d + 0.035))
      }
      ctx.lineTo(x + side * 0.6, y + 2)
      ctx.lineTo(x, y - size)
    }
    ctx.fill()
  }
  function ridge(k: number, ys: number[], pines = 0) {
    const edge: number[] = []
    function divide(i: number, j: number, a: number, b: number, noise: number) {
      if (j <= i + 1) {
        edge[i] = a
        edge[j] = b
        return
      }
      const mid = Math.floor((i + j) / 2),
        v = (a + b) / 2 + (random() - 0.5) * noise
      divide(i, mid, a, v, noise * 0.63)
      divide(mid, j, v, b, noise * 0.63)
    }
    for (let i = 1; i < ys.length; i++)
      divide(
        Math.round(((i - 1) * w) / (ys.length - 1)),
        Math.round((i * w) / (ys.length - 1)),
        ys[i - 1] * h,
        ys[i] * h,
        h * (tall ? 0.092 : 0.14),
      )
    ctx.fillStyle = colors[k]
    ctx.beginPath()
    ctx.moveTo(0, h)
    for (let x = 0; x <= w; x++) ctx.lineTo(x, edge[x])
    ctx.lineTo(w, h)
    ctx.fill()
    if (pines)
      for (let x = 0; x < w; x += 1 + random() * pines * 0.09)
        tree(x, edge[Math.floor(x)] + 1, pines * (0.25 + random() ** 3))
  }
  ridge(
    3,
    tall
      ? [0.41, 0.31, 0.435, 0.4, 0.51, 0.37, 0.49, 0.445, 0.52, 0.38, 0.3]
      : [0.32, 0.21, 0.39, 0.3, 0.47, 0.26, 0.44, 0.38, 0.52, 0.36, 0.55, 0.48, 0.34, 0.5, 0.23, 0.33],
  )
  ridge(
    4,
    tall
      ? [0.36, 0.47, 0.42, 0.55, 0.52, 0.59, 0.49, 0.445, 0.52, 0.36]
      : [0.32, 0.43, 0.27, 0.45, 0.52, 0.39, 0.59, 0.48, 0.61, 0.55, 0.54, 0.36, 0.25, 0.44],
  )
  ridge(
    5,
    tall
      ? [0.45, 0.36, 0.48, 0.5, 0.61, 0.66, 0.58, 0.66, 0.54, 0.45]
      : [0.27, 0.38, 0.56, 0.46, 0.62, 0.69, 0.6, 0.69, 0.57, 0.45, 0.3],
  )
  // Quiet water and the reflection beneath the sun.
  const water = ctx.createLinearGradient(0, h * 0.69, 0, h)
  water.addColorStop(0, colors[1])
  water.addColorStop(1, colors[4])
  ctx.fillStyle = water
  ctx.fillRect(0, h * 0.692, w, h * 0.31)
  for (let i = 0; i < 330; i++) {
    const x = w * (0.18 + 0.72 * random()),
      y = (0.697 + random() * 0.32) * h
    ctx.fillStyle = i % 2 ? 'rgba(255,248,218,.65)' : 'rgba(90,118,120,.17)'
    ctx.fillRect(x, y, w * random() * 0.06, random() * 1.5)
  }
  ridge(6, [0.38, 0.46, 0.52, 0.63, 0.7, 0.8, 1.01, 1.32, 1.31, 0.77, 0.58, 0.47, 0.4], h * 0.056)
  ridge(7, [0.46, 0.57, 0.63, 0.75, 0.81, 0.95, 1.24, 1.46, 1.13, 0.87, 0.73, 0.58, 0.53], h * 0.115)
  ridge(8, [0.58, 0.68, 0.77, 0.88, 1.06, 1.32, 1.35, 1.27, 1.34, 1.1, 0.95, 0.83, 0.72], h * 0.23)
  for (let i = 0; i < 24; i++) {
    const x = i % 2 ? random() * 0.103 * w : w - random() * 0.105 * w
    tree(x, h * 0.88, h * (0.35 + random() * (tall ? 0.24 : 0.44)))
  }
  ctx.strokeStyle = colors[8]
  ctx.lineWidth = 1.25
  for (const [a, b, c] of [
    [0.47, 0.23, 7],
    [0.445, 0.3, 5],
    [0.498, 0.29, 4],
    [0.54, 0.165, 5],
  ]) {
    const x = a * w,
      y = b * h
    ctx.beginPath()
    ctx.moveTo(x - c, y - 2)
    ctx.quadraticCurveTo(x - 3, y - 3, x, y + 1)
    ctx.quadraticCurveTo(x + 2, y - 3, x + c, y - 3)
    ctx.stroke()
  }
  const boatX = 0.588 * w,
    boatY = 0.843 * h
  ctx.save()
  if (tall) {
    for (let i = 0; i < 170; i++) {
      const t = random()
      ctx.fillStyle = i % 3 ? 'rgba(255,249,208,.65)' : 'rgba(245,167,90,.3)'
      ctx.fillRect(
        sunX - w * t * 0.055 + (random() - 0.55) * w * (0.07 + t * 0.16),
        h * (0.694 + t * 0.33),
        2 + random() * w * 0.04,
        random() * 2.4,
      )
    }
    ctx.translate(boatX, boatY)
    ctx.scale(2.15, 2.15)
    ctx.translate(-boatX, -boatY)
  }
  ctx.fillStyle = colors[8]
  ctx.beginPath()
  ctx.moveTo(boatX - 10, boatY)
  ctx.lineTo(boatX + 10, boatY - 1)
  ctx.lineTo(boatX + 6, boatY + 2)
  ctx.lineTo(boatX - 6, boatY + 2)
  ctx.fill()
  ctx.fillStyle = colors[2]
  ctx.beginPath()
  ctx.moveTo(boatX + 1, boatY - (tall ? 24 : h * 0.1))
  ctx.lineTo(boatX - 7, boatY - 2)
  ctx.lineTo(boatX + 1, boatY - 3)
  ctx.fill()
  if (tall) {
    ctx.fillStyle = '#fff5db'
    ctx.beginPath()
    ctx.moveTo(boatX + 2, boatY - 21)
    ctx.lineTo(boatX + 7, boatY - 3)
    ctx.lineTo(boatX + 2, boatY - 3)
    ctx.fill()
    ctx.fillStyle = '#364f4d44'
    ctx.fillRect(boatX - 5, boatY + 3, 10, 1)
    ctx.fillStyle = '#f8794155'
    ctx.beginPath()
    ctx.moveTo(boatX + 1, boatY + 21)
    ctx.lineTo(boatX - 5, boatY + 5)
    ctx.lineTo(boatX + 1, boatY + 5)
    ctx.fill()
  }
  ctx.restore()
  const image = ctx.getImageData(0, 0, el.width, el.height)
  for (let i = 0; i < image.data.length; i += 4) {
    const n = (random() - 0.5) * 20
    for (let j = 0; j < 3; j++) image.data[i + j] += n
  }
  ctx.putImageData(image, 0, 0)
}
let observer: ResizeObserver
onMounted(() => {
  observer = new ResizeObserver(paint)
  observer.observe(canvas.value!)
})
onUnmounted(() => observer?.disconnect())
watch(() => props.theme, paint)
</script>
<template><canvas ref="canvas" class="cover" aria-hidden="true" /></template>
