import { PdfTool } from './pdf-tool';

export default function Home() {
  return (
    <main>
      <h1>PDF Bastion with Next.js</h1>
      <p>Your files never leave this page: they are processed in a Web Worker, on this device.</p>
      <PdfTool />
    </main>
  );
}
