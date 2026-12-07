import api from '../api/index';

export type PersonRole = 'picker' | 'checker';

// Versioned URL: changes whenever the photo changes, so browsers can cache it for good.
export const photoUrl = (role: PersonRole, id: string, photoAt?: string | number | null) =>
  photoAt ? `${api.defaults.baseURL}/photos/${role}/${id}?v=${photoAt}` : null;

// Centre-crop to a square and shrink to a JPEG before uploading (640 px, ~40–90 KB)
// — sharp enough to show enlarged, small enough for slow phone connections.
export async function squareJpeg(file: File, size = 640): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('That file is not an image the browser can open'));
      i.src = url;
    });
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size);
    return canvas.toDataURL('image/jpeg', 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export const uploadPhoto = async (role: PersonRole, id: string, file: File) => {
  const image = await squareJpeg(file);
  const res = await api.put(`/photos/${role}/${id}`, { image });
  return res.data.photo_at as number;
};

export const removePhoto = (role: PersonRole, id: string) => api.delete(`/photos/${role}/${id}`);
