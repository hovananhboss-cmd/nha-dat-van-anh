import { destPoint, haversine, lineLength, parseCornerRows, vn2000ToWgs84, fmtArea } from './geo.js';

// Thứ tự bản đồ là [kinh độ, vĩ độ]; giữ riêng GPS gốc, không thay bằng tâm ranh.
export const DEMO_GPS = Object.freeze([106.72126, 10.94027]);
export const DEMO_MERIDIAN = 105.75;
export const DEMO_VN2000_ROWS = `1210022,957 605979,2481
1210017,957 605979,2231
1210018,086 605953,2231
1210023,086 605953,2481
1210022,957 605979,2481`;

// Browser dùng proj4 có sẵn qua geo.js; Node có thể truyền converter thuần để kiểm thử.
export function createDemoProject(convert = vn2000ToWgs84) {
  const center = [...DEMO_GPS];
  const rows = parseCornerRows(DEMO_VN2000_ROWS).vn;
  const plot = rows.map(({ X, Y }) => [...convert(X, Y, DEMO_MERIDIAN)]);
  const xy = rows.map(({ X, Y }) => [X - rows[0].X, Y - rows[0].Y]);
  // Dịch gốc trước shoelace để không mất phần lẻ diện tích ở tọa độ triệu mét.
  const plotArea = Math.abs(xy.reduce((sum, p, i) => {
    const q = xy[(i + 1) % xy.length];
    return sum + p[0] * q[1] - q[0] * p[1];
  }, 0)) / 2;
  const plotEdges = rows.map((p, i) => {
    const q = rows[(i + 1) % rows.length];
    return Math.hypot(q.X - p.X, q.Y - p.Y);
  });
  const point = (east, north) => destPoint(center, Math.hypot(east, north), Math.atan2(east, north) * 180 / Math.PI);
  const speedKmh = 30;
  const pois = [
    { id: 'va-demo:poi:park', name: 'Công viên minh họa', cat: 'park', east: 350, north: 240 },
    { id: 'va-demo:poi:school', name: 'Trường học minh họa', cat: 'school', east: -480, north: 520 },
    { id: 'va-demo:poi:market', name: 'Chợ minh họa', cat: 'market', east: 620, north: -470 },
  ].map(({ id, name, cat, east, north }) => {
    const lngLat = point(east, north);
    // Đường nối tạo tại máy để diễn hoạt; không phải tuyến đường đã khảo sát/tính qua router.
    const coords = [[...center], point(east * 0.3, north * 0.12), point(east * 0.72, north * 0.62), [...lngLat]];
    const distance = lineLength(coords);
    return {
      id, name, cat, lngLat, dist: haversine(center, lngLat), routeFrom: center.join(','),
      route: { coords, distance, duration: distance / (speedKmh / 3.6), road: false },
    };
  });

  return {
    center, plot, pois, roads: [], landmarks: [], infra: [],
    info: {
      tag: 'Dữ liệu minh họa', title: 'Lô đất mẫu VN-2000 · Dữ liệu minh họa',
      address: '', area: fmtArea(plotArea), size: '5 × 26 m (mẫu VN-2000)',
      legal: 'Không đại diện quyền sử dụng đất',
      price: '', rooms: '', direction: '', extra: '', agent: '', phone: '',
    },
    opts: {
      theme: '#d4af37', mono: false, pace: 1, mode: 'flyover', speedKmh,
      showDims: true, subtitles: false, radius: 1000, orbit: 90, clean: true,
    },
    // Caller chọn style cho stage; giữ nhãn minh họa trong ghi công cả khi video sạch.
    credit: '© OpenStreetMap · © Esri · Dữ liệu minh họa',
    haze: '#cfe0f2', plotArea, plotEdges, media: [],
    script: 'Dữ liệu minh họa. Ranh lô đất dùng tọa độ mẫu VN-2000 để kiểm thử, ba tiện ích là giả lập. '
      + 'Các đường nối được tạo tại máy, không phải tuyến giao thông hay chỉ dẫn thực tế.',
  };
}
