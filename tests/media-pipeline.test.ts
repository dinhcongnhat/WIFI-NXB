import { describe, it, expect } from 'vitest';
import { validateUploadInput, sniffMedia, expectedPartSize, readBoundedBody, verifyChecksum } from '../src/lib/media-upload-policy';
import { normalizeMediaFile, videoArguments, videoDemuxer } from '../src/lib/media-normalization';
import { markupText, validateMedia } from '../src/lib/media-validation';
import { createHash } from 'node:crypto';

describe('durable media boundaries', () => {
  it('enforces declared sizes independently of names and MIME claims', () => {
    expect(() => validateUploadInput({name:'a.jpg',size:52_428_801,type:'image/jpeg'})).toThrow();
    expect(() => validateUploadInput({name:'a.mov',size:1_073_741_825,type:'video/quicktime'})).toThrow();
    expect(() => validateUploadInput({name:'a',size:0,type:'image/png'})).toThrow();
    expect(validateUploadInput({name:'a.mov',size:1_073_741_824,type:'video/quicktime'}).type).toBe('video');
  });
  it('sniffs HEIC, MOV and images from bytes and rejects HTML', () => {
    expect(sniffMedia(Buffer.from('0000ftypheic00000000'))).toEqual({type:'image',format:'heic'});
    expect(sniffMedia(Buffer.from('0000ftypqt  00000000'))).toEqual({type:'video',format:'mov'});
    expect(sniffMedia(Buffer.from([137,80,78,71,13,10,26,10]))).toEqual({type:'image',format:'png'});
    expect(() => sniffMedia(Buffer.from('<html>bad</html>'))).toThrow();
  });
  it('rejects missing, extra and truncated parts', () => {
    expect(expectedPartSize(8_388_611, 1)).toBe(8_388_608);
    expect(expectedPartSize(8_388_611, 2)).toBe(3);
    expect(() => expectedPartSize(8_388_611, 3)).toThrow();
    expect(() => expectedPartSize(10, 0)).toThrow();
  });
  it('limits actual bytes when content-length is absent and validates sha256', async () => {
    const stream = new ReadableStream<Uint8Array>({start(c){c.enqueue(new Uint8Array(5));c.enqueue(new Uint8Array(6));c.close();}});
    await expect(readBoundedBody(stream,10)).rejects.toThrow();
    const bytes=Buffer.from('abc');
    expect(verifyChecksum(bytes,createHash('sha256').update(bytes).digest('hex'))).toBe(true);
    expect(verifyChecksum(bytes,'0'.repeat(64))).toBe(false);
  });
  it('normalizes portrait HDR video with bounded CPU, compatible codecs and faststart', () => {
    const args=videoArguments('in.mov','out.mp4',true);
    expect(args).toContain('libx264');expect(args).toContain('aac');expect(args).toContain('yuv420p');
    expect(args).toContain('+faststart');expect(args[args.indexOf('-threads')+1]).toBe('2');
    expect(args[args.indexOf('-vf')+1]).toContain('tonemap');
    expect(args[args.indexOf('-vf')+1]).toContain('force_original_aspect_ratio=decrease');
  });
});
describe('media input hardening (F-10ef9807f5, F-fd54dbe6ac)', () => {
  it('pins FFmpeg to local files and the sniffed container demuxer', () => {
    const args = videoArguments('/work/media-1/source', '/work/media-1/asset.mp4', false, 'matroska');
    const input = args.indexOf('-i');
    expect(args.slice(input - 4, input + 2)).toEqual(['-protocol_whitelist', 'file', '-f', 'matroska', '-i', 'file:/work/media-1/source']);
    expect(videoDemuxer('mp4')).toBe('mov');
    for (const format of ['hls', 'concat', 'm3u8', 'constructor', '__proto__']) expect(() => videoDemuxer(format)).toThrow();
  });
  it('refuses input paths outside the scratch directory', async () => {
    await expect(normalizeMediaFile('/work/media-1/../../etc/passwd', '/work/media-1', 'video')).rejects.toThrow(/scratch directory/);
  });
  it('rejects SVG DTDs and references hidden by padding or UTF-16 encoding', async () => {
    const svg = '<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY x SYSTEM "file:///etc/passwd">]><svg xmlns="http://www.w3.org/2000/svg">&x;</svg>';
    for (const buffer of [Buffer.concat([Buffer.alloc(5000, 0x20), Buffer.from(svg)]), Buffer.from('\ufeff' + svg, 'utf16le'), Buffer.from(svg, 'utf16le').swap16()]) {
      expect(markupText(buffer)).toContain('<!DOCTYPE svg');
      await expect(validateMedia(buffer)).rejects.toThrow();
    }
    expect(markupText(Buffer.from([0x89, 0x50, 0x4e, 0x47]))).toBeNull();
  });
});

