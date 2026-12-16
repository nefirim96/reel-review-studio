// ep1 v5 구간 메타 생성: compose_v5.py와 같은 방식(클립 길이 - 경계별 디졸브 누적)으로 p1~p13 시작점을 계산한다.
// 클립 길이는 ffprobe 실측값(p1 5.175s, p2~p13 4.25s), 디졸브는 0.08s(p4→p5 경계만 0.25s)를 고정 입력으로 둔다.
// v5 구성: p1~p4·p10~p13 = chain_v5 재생성, p5~p9 = chain_v4 재활용.
import { writeFileSync } from 'node:fs';

const FPS = 24;
const XF = 0.08;
const TOTAL_FRAMES = 1321; // 540p 웹 인코딩 ffprobe nb_read_frames
const durs = [5.175, ...Array(12).fill(4.25)];
const xfs = Array(12).fill(XF);
xfs[3] = 0.25; // p4 → p5
const scenes = [
  '아이가 오른손 주먹에 깃털 대를 꼭 쥔 채 무릎걸음으로 잠든 고양이(모찌)에게 다가감',
  '아이가 무릎 꿇고 손가락에 쥔 깃털로 고양이 코를 간질이며 웃음을 참음, 고양이 재채기 후 눈을 뜸',
  '깨어난 고양이가 앉아 아이 손의 깃털을 앞발로 툭툭 침, 아이는 눈을 감고 웃음, 방울 소리',
  '고양이가 다가와 아이 가슴을 머리·앞발로 밀고, 아이가 러그에 누워 웃음(깃털은 옆에 떨어짐)',
  '아이가 일어나 앉고 고양이가 러그 위 깃털을 냄새 맡고 입에 뭄',
  '고양이가 깃털을 물고 소파 오른쪽 모서리 뒤로 달아남, 아이는 웃으며 기어갈 준비',
  '아이가 빈손으로 러그 위를 기어 소파 모서리로 향함, 모서리 뒤에 고양이 꼬리 끝만 보임',
  '아이가 모서리 옆을 엿보자 고양이가 튀어나오고 아이는 놀라 앉아 웃음',
  '러그 가운데에서 함께 뒹굴며 고양이가 아이의 빈 손을 톡톡 침',
  '누워 있던 아이가 같은 자리에서 몸을 굴려 일어나 앉고, 손가락을 꼬물거리자 고양이가 앞발로 톡톡 침',
  '아이가 웃으며 러그에 뒤로 눕고, 고양이가 옆에서 뒤집어 방울을 건드림',
  '지친 아이가 소파 앞에 기대 앉고 고양이가 옆에 웅크려 크게 하품',
  '햇살 속에서 서로 기대고 아이의 장난스러운 미소, 고양이 느린 눈 깜빡임으로 마무리',
];
const acts = [1, 1, 1, 1, 2, 2, 2, 2, 2, 3, 3, 3, 3];

const starts = [0];
durs.slice(0, -1).forEach((d, i) => starts.push(+(starts.at(-1) + d - xfs[i]).toFixed(3)));
const segments = starts.map((s, i) => {
  const end = i < starts.length - 1 ? starts[i + 1] : +(TOTAL_FRAMES / FPS).toFixed(3);
  const frameStart = Math.round(s * FPS);
  const frameEnd = i < starts.length - 1 ? Math.round(starts[i + 1] * FPS) - 1 : TOTAL_FRAMES - 1;
  return { id: `p${i + 1}`, act: acts[i], start: s, end, frameStart, frameEnd, scene: scenes[i], note: '' };
});

const ep = {
  id: 'ep1-v5',
  title: '콩이와 모찌 1화 · 깃털 장난 (v5)',
  src: '/videos/kongi_ep01_v5.mp4',
  sourceFile: 'kongi_ep01_prank/final/kongi_mochi_ep01_prank_v5.mp4',
  sourceResolution: '1080x1920',
  webResolution: '540x960',
  fps: FPS,
  duration: 55.1,
  totalFrames: TOTAL_FRAMES,
  crossfade: XF,
  style: 'Pixar-style 3D, 고정 원거리 카메라, 대사 없음, FreeVideo H3 --continue-from + --continue-anchor 체이닝 (704x1248 → 1080x1920)',
  segments,
};
writeFileSync(new URL('../src/data/ep1_v5.json', import.meta.url), JSON.stringify(ep, null, 2) + '\n');
console.log(segments.map((s) => `${s.id} ${s.start}-${s.end} f${s.frameStart}-${s.frameEnd}`).join('\n'));
