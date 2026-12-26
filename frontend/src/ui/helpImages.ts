const rawModules = import.meta.glob<string>('../../../docs/bilder/*.{webp,png,svg}', {
  eager: true,
  import: 'default',
})

const imageMap = new Map<string, string>()
for (const [path, url] of Object.entries(rawModules)) {
  const file = path.split('/').pop()
  if (file) imageMap.set(file.toLowerCase(), url)
}

export function resolveHelpImage(file: string): string | undefined {
  return imageMap.get(file.toLowerCase())
}
