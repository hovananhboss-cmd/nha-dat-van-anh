// Tạo kịch bản lời đọc theo mẫu (không cần AI, không tốn phí)
import { CATS } from './data.js';
import { fmtDist } from './geo.js';
import { poiSub } from './scenes.js';

export const TONES = {
  pro: 'Chuyên nghiệp',
  sale: 'Chốt sale (khẩn trương)',
  friendly: 'Thân thiện, gần gũi',
  fun: 'Vui vẻ, hài hước',
};

function poiPhrase(p, speed) {
  const sub = p.route ? poiSub(p, speed).replace(' · ', ', khoảng ') : 'cách khoảng ' + fmtDist(p.dist);
  return `${p.name} (${sub})`.replace(/(\d),(\d)/g, '$1 phẩy $2');
}

export function generateScript({ info, pois, roads, tone = 'pro', speedKmh = 30, hasIso }) {
  const title = info.title || 'bất động sản này';
  const addr = info.address ? ` tại ${info.address}` : '';
  const price = info.price ? info.price : '';
  const area = info.area ? info.area.replace('m²', 'mét vuông').replace('m2', 'mét vuông') : '';
  const selectedRoad = roads && roads[0];
  const connectorDist = selectedRoad && selectedRoad.connector && selectedRoad.connector.distance;
  const roadDist = Number.isFinite(connectorDist) && connectorDist >= 0 ? connectorDist : selectedRoad && selectedRoad.dist;
  const road = selectedRoad && selectedRoad.name ? `Kết nối tới ${selectedRoad.name}${Number.isFinite(roadDist) && roadDist >= 0 ? ', khoảng ' + fmtDist(roadDist).replace(/(\d),(\d)/g, '$1 phẩy $2') : ''}.` : '';
  const near = (pois || []).slice(0, 6);
  const list = near.map((p) => poiPhrase(p, speedKmh));
  const cats = [...new Set(near.map((p) => CATS[p.cat].label.toLowerCase()))].slice(0, 4).join(', ');
  const L = [];
  if (tone === 'sale') {
    L.push(`Cơ hội hiếm! ${title}${addr}.`);
    if (area || price) L.push(`${area ? 'Diện tích ' + area : ''}${area && price ? ', ' : ''}${price ? 'giá chỉ ' + price : ''}.`);
    if (road) L.push(road);
    if (list.length) L.push(`Xung quanh đầy đủ tiện ích: ${list.join('; ')}.`);
    if (hasIso) L.push(`Chỉ năm đến mười lăm phút di chuyển là tới trung tâm khu vực.`);
    if (info.legal) L.push(`Pháp lý ${info.legal}, sang tên ngay.`);
    L.push(`Số lượng có hạn, liên hệ ngay ${info.agent || 'em'}${info.phone ? ' số ' + spellPhone(info.phone) : ''} để xem nhà hôm nay!`);
  } else if (tone === 'friendly') {
    L.push(`Xin chào cả nhà! Hôm nay ${info.agent || 'mình'} gửi đến mọi người ${title}${addr}.`);
    if (area) L.push(`Diện tích ${area}${info.size ? ', kích thước ' + info.size : ''}.`);
    if (road) L.push(road);
    if (list.length) L.push(`Quanh đây có ${list.join('; ')}.`);
    if (cats) L.push(`Nói chung là ${cats} đều gần, cuộc sống rất thoải mái.`);
    if (price) L.push(`Giá ${price}${info.legal ? ', pháp lý ' + info.legal : ''}.`);
    L.push(`Ai quan tâm thì nhắn ${info.agent || 'mình'}${info.phone ? ' qua số ' + spellPhone(info.phone) : ''} nhé!`);
  } else if (tone === 'fun') {
    L.push(`Đi đâu cũng gần, về nhà là sướng! Đó chính là ${title}${addr}.`);
    if (list.length) L.push(`Con đi học? ${near.find((p) => /school|kinder/.test(p.cat)) ? 'Trường ngay gần.' : 'Chuyện nhỏ.'} Đi chợ, siêu thị? Vài phút là tới. Cụ thể: ${list.join('; ')}.`);
    if (road) L.push(road);
    if (area || price) L.push(`${area ? 'Diện tích ' + area : ''}${area && price ? ', ' : ''}${price ? 'giá ' + price + ', nghe là muốn chốt' : ''}.`);
    L.push(`Gọi ngay ${info.agent || ''}${info.phone ? ' ' + spellPhone(info.phone) : ''}, kẻo người khác nhanh tay hơn!`);
  } else {
    L.push(`Giới thiệu ${title}${addr}.`);
    if (area) L.push(`Diện tích ${area}${info.size ? ', kích thước ' + info.size : ''}${info.direction ? ', hướng ' + info.direction : ''}.`);
    if (road) L.push(road);
    if (list.length) L.push(`Các tiện ích lân cận gồm: ${list.join('; ')}.`);
    if (hasIso) L.push(`Từ vị trí này, bán kính mười lăm phút di chuyển bao phủ toàn bộ các tiện ích thiết yếu.`);
    if (info.legal) L.push(`Pháp lý: ${info.legal}.`);
    if (price) L.push(`Giá bán ${price}.`);
    L.push(`Quý khách quan tâm vui lòng liên hệ ${info.agent || ''}${info.phone ? ', số điện thoại ' + spellPhone(info.phone) : ''}.`);
  }
  return L.filter((s) => s && s !== '.').join('\n');
}

export const SCENE_SCRIPT_LIMITS = Object.freeze({ maxScenes: 80, maxTextLength: 600, maxTotalLength: 24000 });

/** Ước lượng âm tiết theo khoảng trắng, chừa nhịp nghỉ; tối thiểu một nhãn ngắn. */
export function sceneScriptWordLimit(durationSeconds) {
  if (durationSeconds === undefined) return Infinity;
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) throw new Error('Thời lượng cảnh phải là số dương.');
  return Math.max(2, Math.floor((durationSeconds - 0.4) * 3));
}

/** Giữ sceneKey của timeline khi caller chỉ tạo lại một cảnh; cảnh chưa có khóa được đánh số theo thứ tự. */
export function describeScriptScenes(scenes) {
  if (!Array.isArray(scenes) || scenes.length > SCENE_SCRIPT_LIMITS.maxScenes) {
    throw new Error(`Danh sách cảnh phải là mảng, tối đa ${SCENE_SCRIPT_LIMITS.maxScenes} cảnh.`);
  }
  const counts = new Map();
  const keys = new Set();
  return Array.from(scenes, (scene) => {
    if (!scene || typeof scene.name !== 'string' || !/^[a-z][a-z0-9-]{0,47}$/.test(scene.name)) {
      throw new Error('Tên cảnh không hợp lệ.');
    }
    sceneScriptWordLimit(scene.dur);
    let occurrenceIndex = counts.get(scene.name) || 0;
    if (scene.sceneKey !== undefined) {
      const match = typeof scene.sceneKey === 'string' && /^([a-z][a-z0-9-]{0,47}):(0|[1-9]\d*)$/.exec(scene.sceneKey);
      if (!match || match[1] !== scene.name || !Number.isSafeInteger(Number(match[2]))) {
        throw new Error('Khóa cảnh không hợp lệ hoặc không khớp tên cảnh.');
      }
      occurrenceIndex = Number(match[2]);
    }
    const sceneKey = `${scene.name}:${occurrenceIndex}`;
    if (keys.has(sceneKey)) throw new Error('Khóa cảnh bị trùng.');
    keys.add(sceneKey);
    counts.set(scene.name, Math.max(counts.get(scene.name) || 0, occurrenceIndex + 1));
    return { sceneKey, name: scene.name, occurrenceIndex, dur: scene.dur };
  });
}

export function generateSceneScript({ scenes, info = {}, pois = [], roads = [], tone = 'pro', speedKmh = 30,
  landmarks = [], infra = [], scanRadius } = {}) {
  const descriptors = describeScriptScenes(scenes);
  if (!info || typeof info !== 'object' || Array.isArray(info) ||
      ![pois, roads, landmarks, infra].every(Array.isArray)) {
    throw new Error('Thông tin bất động sản và danh sách tiện ích, đường, điểm mốc không hợp lệ.');
  }
  if (!Object.hasOwn(TONES, tone)) throw new Error('Phong cách lời đọc không hợp lệ.');
  if (!Number.isFinite(speedKmh) || speedKmh <= 0) throw new Error('Tốc độ di chuyển phải là số dương.');
  if (scanRadius !== undefined && (!Number.isFinite(scanRadius) || scanRadius < 0)) {
    throw new Error('Bán kính quét phải là số không âm.');
  }
  const field = (value) => {
    if (value === undefined || value === null) return '';
    if (typeof value !== 'string' && !(typeof value === 'number' && Number.isFinite(value))) {
      throw new Error('Nội dung lời đọc phải là văn bản hoặc số hữu hạn.');
    }
    return String(value).replace(/\s+/g, ' ').trim();
  };
  const distance = (value) => Number.isFinite(value) && value >= 0;
  const spokenDist = (value) => fmtDist(value).replace(/(\d),(\d)/g, '$1 phẩy $2');
  const place = (item) => {
    const name = field(item && (item.short || item.name));
    if (!name) return '';
    if (item.route && distance(item.route.distance)) return poiPhrase({ ...item, name }, speedKmh);
    return name + (distance(item.dist) ? `, cách khoảng ${spokenDist(item.dist)}` : '');
  };
  const title = field(info.title) || 'bất động sản này';
  const address = field(info.address);
  const area = field(info.area).replace(/m²|m2/g, 'mét vuông');
  const details = [area && `Diện tích ${area}`, field(info.size) && `kích thước ${field(info.size)}`,
    field(info.rooms) && `kết cấu ${field(info.rooms)}`, field(info.direction) && `hướng ${field(info.direction)}`,
    field(info.legal) && `pháp lý theo thông tin cung cấp: ${field(info.legal)}`].filter(Boolean);
  const roadItems = roads.some((road) => road && road.connector) ? roads.filter((road) => road && road.connector) : roads;
  const openings = { pro: 'Giới thiệu', sale: 'Khám phá', friendly: 'Cùng xem', fun: 'Ghé xem' };
  let totalLength = 0;
  return descriptors.map(({ sceneKey, name, occurrenceIndex, dur }) => {
    const limit = sceneScriptWordLimit(dur);
    const choose = (...candidates) => candidates.find((text) => text && text.split(/\s+/).length <= limit);
    const prefixes = (items, label) => items.map((_, i) => label + items.slice(0, items.length - i).join(', ') + '.');
    let text;
    switch (name) {
      case 'intro': text = choose(`${openings[tone]} ${title}${address ? ' tại ' + address : ''}.`,
        `${title}${address ? ' tại ' + address : ''}.`, `${title}.`, 'Vị trí.'); break;
      case 'zoomlot': text = choose(...prefixes(details, ''), area && `${area}.`, `Cận cảnh vị trí ${title}.`, 'Thông tin.'); break;
      case 'plot': text = choose(`Quan sát hình dáng và vị trí ${title} từ trên cao.`,
        'Góc nhìn bất động sản từ trên cao.', 'Góc nhìn trên cao.', 'Trên cao.'); break;
      case 'road': {
        const road = roadItems[occurrenceIndex];
        const roadName = field(road && road.name);
        const dist = road && road.connector && distance(road.connector.distance) ? road.connector.distance : road && road.dist;
        text = choose(roadName && `Kết nối tới ${roadName}${distance(dist) ? ', khoảng ' + spokenDist(dist) : ''}.`,
          roadName && `Kết nối tới ${roadName}.`, roadName && `${roadName}.`, 'Quan sát kết nối đường trên bản đồ.', 'Đường đi.');
        break;
      }
      case 'iso': text = choose('Các vùng thời gian di chuyển được thể hiện trên bản đồ.', 'Vùng di chuyển ước tính.', 'Di chuyển.'); break;
      case 'scan': text = choose(`Quét các tiện ích xung quanh${scanRadius !== undefined ? ' trong bán kính ' + spokenDist(scanRadius) : ' vị trí bất động sản'}.`,
        scanRadius !== undefined && `Tiện ích trong bán kính ${spokenDist(scanRadius)}.`, 'Quét tiện ích quanh đây.', 'Tiện ích.'); break;
      case 'radar': text = choose('Quan sát các tiện ích đã chọn trên bản đồ khu vực.', 'Các tiện ích đã chọn.', 'Tiện ích.'); break;
      case 'poi': {
        const poi = pois[occurrenceIndex];
        const description = place(poi), label = field(poi && (poi.short || poi.name));
        text = choose(description && description + '.', label && label + '.',
          'Quan sát vị trí tiện ích trên bản đồ.', 'Tiện ích.');
        break;
      }
      case 'overview': text = choose('Toàn cảnh vị trí bất động sản cùng các tiện ích đã chọn.', 'Vị trí và tiện ích đã chọn.', 'Toàn cảnh.'); break;
      case 'region': {
        const landmark = landmarks[occurrenceIndex];
        const description = place(landmark), label = field(landmark && (landmark.short || landmark.name));
        text = choose(description && `Kết nối vùng tới ${description}.`, label && `Kết nối ${label}.`, label && `${label}.`,
          'Quan sát kết nối từ bất động sản tới điểm mốc trên bản đồ.', 'Kết nối.');
        break;
      }
      case 'region-all': text = choose('Tổng quan các điểm mốc kết nối vùng đã chọn.', 'Các kết nối vùng đã chọn.', 'Kết nối.'); break;
      case 'infra': {
        const names = infra.map((item) => field(item && item.name)).filter(Boolean);
        text = choose(names.length && `Các tuyến hạ tầng trên bản đồ: ${names.join(', ')}.`, ...prefixes(names, 'Hạ tầng: '),
          'Quan sát các tuyến hạ tầng được chọn trên bản đồ.', 'Hạ tầng.');
        break;
      }
      case 'media': text = choose('Hình ảnh bổ sung về bất động sản do người dùng cung cấp.', 'Hình ảnh được cung cấp.', 'Hình ảnh.'); break;
      case 'outro': {
        const agent = field(info.agent), phone = field(info.phone), price = field(info.price);
        text = choose(`${price ? 'Giá theo thông tin cung cấp: ' + price + '. ' : ''}${agent || phone ? 'Liên hệ ' + (agent || 'người giới thiệu') + (phone ? ', số điện thoại ' + spellPhone(phone) : '') + ' để tìm hiểu thêm.' : 'Cảm ơn quý khách đã theo dõi.'}`,
          (agent || phone) && `Liên hệ ${agent}${agent && phone ? ': ' : ''}${phone ? spellPhone(phone) : ''}.`,
          agent && `Liên hệ ${agent}.`, phone && `Liên hệ ${spellPhone(phone)}.`,
          price && `Giá theo thông tin cung cấp: ${price}.`, 'Cảm ơn quý khách đã theo dõi.', 'Cảm ơn.');
        break;
      }
      default: text = choose(`Tiếp tục quan sát vị trí ${title} trên bản đồ.`, 'Vị trí trên bản đồ.', 'Vị trí.');
    }
    totalLength += text.length;
    if (text.length > SCENE_SCRIPT_LIMITS.maxTextLength || totalLength > SCENE_SCRIPT_LIMITS.maxTotalLength) {
      throw new Error('Nội dung kịch bản quá dài; hãy rút gọn thông tin cung cấp.');
    }
    return { sceneKey, text };
  });
}

function spellPhone(p) {
  return String(p).replace(/[^\d]/g, '').replace(/(\d{4})(\d{3})(\d+)/, '$1 $2 $3');
}
