import { t } from '../i18n'
import { imageType } from './book'

const imageExtensions: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/avif': 'avif',
}

export const acceptedImages = Object.keys(imageExtensions).join(',')
export async function readAttachments(files: File[]) {
  if (files.reduce((size, f) => size + f.size, 0) > 4 * 1024 * 1024)
    throw Error('一次最多插入 4 MB 的图片或附件，请压缩或分批添加')
  return Promise.all(
    files.map(async (f) => {
      if (!f.size) throw Error('文件为空，无法插入')
      const ext = imageExtensions[f.type.toLowerCase()]
      let name = f.name || t('pastedImage')
      if (ext && !imageType(name)) name += '.' + ext
      return { name, bytes: new Uint8Array(await f.arrayBuffer()), image: imageType(name) }
    }),
  )
}

export function draggingFiles(event: DragEvent) {
  const transfer = event.dataTransfer
  return !!transfer && (transfer.types.includes('Files') || transfer.files.length > 0)
}
