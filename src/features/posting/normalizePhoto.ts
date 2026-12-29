const MAX_EDGE = 2560
const MIN_EDGE = 640
// Decoding takes about 4 bytes a pixel, however small the file.
const MAX_PIXELS = 64_000_000
const QUALITY = 0.9

function load(image: HTMLImageElement, url: string) {
  return new Promise<void>((resolve, reject) => {
    image.onload = () => resolve()
    image.onerror = () => reject(new Error('The photo can’t be decoded.'))
    image.src = url
  })
}

function encode(canvas: HTMLCanvasElement, type: string) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('The photo can’t be encoded.'))),
      type,
      QUALITY,
    )
  })
}

// A copy drawn anew from the photo's pixels, so without its file name or metadata such as the
// location. Throws rather than ever returning the original. The copy's type can differ from the
// photo's: a browser that can't encode WebP produces PNG.
export async function normalizePhoto(photo: File, maxBytes: number, signal?: AbortSignal) {
  signal?.throwIfAborted()
  const url = URL.createObjectURL(photo)
  const canvas = document.createElement('canvas')
  try {
    // An <img> applies the EXIF orientation, also when it is drawn.
    const image = new Image()
    await load(image, url)
    signal?.throwIfAborted()
    const { naturalWidth: width, naturalHeight: height } = image
    if (!width || !height || width * height > MAX_PIXELS) {
      throw new Error('The photo’s dimensions aren’t supported.')
    }

    for (let edge = MAX_EDGE; edge >= MIN_EDGE; edge /= 2) {
      const scale = Math.min(1, edge / Math.max(width, height))
      canvas.width = Math.max(1, Math.round(width * scale))
      canvas.height = Math.max(1, Math.round(height * scale))
      const context = canvas.getContext('2d')
      if (!context) throw new Error('The photo can’t be drawn.')
      context.imageSmoothingQuality = 'high'
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
      const copy = await encode(canvas, photo.type)
      signal?.throwIfAborted()
      if (copy.size <= maxBytes) return copy
    }
    throw new Error('The photo is too large.')
  } finally {
    URL.revokeObjectURL(url)
    // Safari frees a canvas's memory late unless it is emptied.
    canvas.width = canvas.height = 0
  }
}
