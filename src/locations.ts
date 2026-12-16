export type Coordinate = [number, number, number];
export type Place = {
  id: string;
  title: string;
  description: string;
  eye: Coordinate;
  look: Coordinate;
  marker?: Coordinate;
  arrival?: Coordinate;
  fov?: number;
  walk?: Coordinate;
  walkLook?: Coordinate;
  walkArrival?: Coordinate;
};

const gateEye: Coordinate = [20.7, .92, -33.05];
export const entrance: Place = {
  id: 'gerbang', title: 'Gerbang Kolam',
  description: 'Di tepi kolam, menghadap jalur taman menuju Vila 1.',
  eye: [31, 5.8, -39.3], look: [8, 1.7, -34.1],
  fov: 76, walk: gateEye, walkLook: [17.5, 1.2, -33.05],
};

export const places: Place[] = [
  {
    id: 'tapak', title: 'Tampilan udara',
    description: 'Dua vila di antara teras hijau dan kolam bertingkat.',
    eye: [79, 43, -5], look: [13, 0, -30],
  },
  {
    id: 'kolam', title: 'Tepi Kolam',
    description: 'Riak di permukaan kolam dengan ubin terlihat dari tepi.',
    eye: [34.25, 4.1, -38.4], look: [11.3, 1.90, -48.3], fov: 49,
    marker: [20.9, .6, -43], arrival: [40, 10, -35],
    walk: [20.7, .92, -33.05], walkLook: [17.5, 1.2, -33.05], walkArrival: [24.9, 4.8, -33.6],
  },
  {
    id: 'vila-1', title: 'Vila 1',
    description: 'Naik lewat tangga taman atau mulai dari bordes untuk masuk ke ruang utama.',
    eye: [34, 8, -7], look: [8.2, 3.8, -15.7],
    marker: [8, 8.5, -17], arrival: [38, 15, -8],
    walk: [9.61, 11.40, -22.94], walkLook: [5.15, 10.98, -20.74], walkArrival: [13.4, 13.1, -21.3],
  },
  {
    id: 'vila-3', title: 'Vila 3',
    description: 'Jalur di belakang taman tersambung ke teras dan pintu masuk vila.',
    eye: [31, 7, -34], look: [7, 4.1, -46.5],
    marker: [8, 9, -47], arrival: [36, 14, -32],
    walk: [-.64, 9.42, -38.30], walkLook: [.21, 9.31, -42.34], walkArrival: [1.3, 11.8, -35.7],
  },
  entrance,
];

export const media = (name: string) => new URL(import.meta.env.BASE_URL + name, document.baseURI).href;
