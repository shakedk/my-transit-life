import type { Metadata } from 'next';
import { Editor } from '@/editor/Editor';

export const metadata: Metadata = { title: 'Editor · Transit Life' };

export default function EditorPage() {
  return <Editor />;
}
