import { useEffect, useRef, useState } from 'react';
import type * as React from 'react';
import { Button } from '~/components/ui/button';
import { Dialog } from '~/components/ui/dialog';
import { Field, Input } from '~/components/ui/field';
import { config } from '~/lanyard.config';
import type { Person } from '~/org/types';
import { Problem, useWork } from './bits';
import { useSpace } from './workspace';

const view = 300;

/** Crops a portrait in the browser. The canvas writes a new picture, so where
 * and when it was taken never leaves this device. */
export default function PhotoDialog({ person, onClose }: { person: Person; onClose: () => void }) {
  const space = useSpace();
  const work = useWork();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [image, setImage] = useState<ImageBitmap | null>(null);
  const [zoom, setZoom] = useState(1);
  const [at, setAt] = useState({ x: 0.5, y: 0.42 });
  const [alt, setAlt] = useState(person.photoAlt);
  const drag = useRef<{ x: number; y: number; at: typeof at } | null>(null);

  const side = image ? Math.min(image.width, image.height) / zoom : 1;
  const hold = (next: typeof at) => {
    if (!image) return next;
    const halfX = side / image.width / 2;
    const halfY = side / image.height / 2;
    return { x: Math.min(1 - halfX, Math.max(halfX, next.x)), y: Math.min(1 - halfY, Math.max(halfY, next.y)) };
  };
  const paint = (target: HTMLCanvasElement, pixels: number) => {
    if (!image) return;
    target.width = target.height = pixels;
    const ctx = target.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, pixels, pixels);
    const spot = hold(at);
    ctx.drawImage(image, spot.x * image.width - side / 2, spot.y * image.height - side / 2, side, side, 0, 0, pixels, pixels);
  };
  useEffect(() => {
    if (canvas.current) paint(canvas.current, view * 2);
  }, [image, zoom, at]);

  const choose = (file: File | undefined) =>
    work.run(async () => {
      if (!file) return;
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('Choose a JPEG, PNG, or WebP picture.');
      if (file.size > config.limits.photoBytes) throw new Error('This picture is over 10 MB. Choose a smaller one.');
      let next: ImageBitmap;
      try {
        next = await createImageBitmap(file);
      } catch {
        throw new Error('This picture can’t be opened. Try another one.');
      }
      if (Math.min(next.width, next.height) < 96) throw new Error('This picture is too small. Choose 1 that is at least 96 pixels wide and tall.');
      setZoom(1);
      setAt({ x: 0.5, y: 0.42 });
      setImage(next);
    });
  const save = () =>
    work.run(async () => {
      const out = document.createElement('canvas');
      paint(out, Math.min(config.limits.photoPixels, Math.max(240, Math.round(side))));
      const make = (type: string) => new Promise<Blob | null>((resolve) => out.toBlob(resolve, type, 0.86));
      let blob = await make('image/webp');
      if (!blob || blob.type !== 'image/webp') blob = await make('image/jpeg');
      if (!blob) throw new Error('This browser can’t save the picture.');
      await space.setPhoto(person.id, blob, alt);
      onClose();
    });
  const onMove = (event: React.PointerEvent) => {
    if (!drag.current || !image) return;
    const scale = side / view;
    setAt(hold({ x: drag.current.at.x - ((event.clientX - drag.current.x) * scale) / image.width, y: drag.current.at.y - ((event.clientY - drag.current.y) * scale) / image.height }));
  };
  const nudge = (event: React.KeyboardEvent) => {
    const by = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, -0.02], ArrowDown: [0, 0.02] }[event.key];
    if (!by) return;
    event.preventDefault();
    setAt(hold({ x: at.x + by[0]!, y: at.y + by[1]! }));
  };

  return (
    <Dialog open onClose={onClose} title={`Portrait of ${person.name}`} about={`JPEG, PNG, or WebP, up to 10 MB. Lanyard keeps the square you choose and removes where the picture was taken.${space.kind === 'online' ? '' : ' It stays in this browser.'}`}>
      <Field label='Picture'>{(p) => <Input {...p} type='file' accept='image/jpeg,image/png,image/webp' className='py-2 file:mr-3 file:border-0 file:bg-navy file:px-3 file:py-1 file:font-semibold file:text-white' onChange={(event) => void choose(event.target.files?.[0])} />}</Field>
      {image ? (
        <>
          <canvas
            ref={canvas}
            tabIndex={0}
            role='application'
            aria-label='The square that is kept. Drag it, or use the arrow keys.'
            style={{ width: view, height: view, touchAction: 'none' }}
            className='max-w-full cursor-grab self-center border-2 border-navy'
            onKeyDown={nudge}
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
              drag.current = { x: event.clientX, y: event.clientY, at: hold(at) };
            }}
            onPointerMove={onMove}
            onPointerUp={() => (drag.current = null)}
          />
          <Field label='Zoom'>{(p) => <input {...p} type='range' min={1} max={4} step={0.05} value={zoom} onChange={(event) => setZoom(Number(event.target.value))} className='h-11 accent-navy' />}</Field>
          <Field label='Describe the picture' hint='For people who can’t see it.'>{(p) => <Input {...p} maxLength={200} placeholder='Smiling, in a yellow rain jacket' value={alt} onChange={(event) => setAlt(event.target.value)} />}</Field>
        </>
      ) : null}
      <Problem>{work.error}</Problem>
      <div className='flex flex-wrap gap-3'>
        <Button disabled={!image || work.busy} onClick={save}>{work.busy ? 'Saving…' : 'Use this portrait'}</Button>
        {person.photo ? (
          <Button look='line' disabled={work.busy} onClick={() => work.run(async () => (await space.commit([{ op: 'editPerson', id: person.id, set: { photo: '', photoAlt: '' } }]), onClose()))}>Go back to the flag</Button>
        ) : null}
      </div>
    </Dialog>
  );
}
