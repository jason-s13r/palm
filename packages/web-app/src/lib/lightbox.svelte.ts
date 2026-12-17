/** The full-screen picture viewer, opened from a post's pictures. */
export interface Picture {
  src: string;
  alt?: string | null;
  /** Where the original lives, for "Open original". */
  original?: string | null;
}

class Lightbox {
  pictures = $state<Picture[]>([]);
  index = $state(0);

  open(pictures: Picture[], index = 0) {
    this.pictures = pictures;
    this.index = index;
  }

  close() {
    this.pictures = [];
  }

  step(by: number) {
    const n = this.pictures.length;
    if (n) this.index = (this.index + by + n) % n;
  }
}

export const lightbox = new Lightbox();
