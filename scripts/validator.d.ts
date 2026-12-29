declare module 'gltf-validator' {
  export function validateBytes(
    data: Uint8Array,
    opts: { format: 'glb'; maxIssues: number }
  ): Promise<{
    issues: {
      numErrors: number
      truncated: boolean
      messages: { severity: number; message: string; pointer?: string }[]
    }
  }>
}
