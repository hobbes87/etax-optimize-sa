declare module 'pdf-parse/lib/pdf-parse.js' {
  export default function pdfParse(data: Uint8Array): Promise<{ text: string }>;
}
