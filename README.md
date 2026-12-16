# Reel Review Studio

릴스 영상을 프레임·구간 단위로 검수하고, 수정요청을 AI 재렌더용 구조화 프롬프트로 추출하는 정적 웹앱입니다 (Vite + React + TypeScript).

## 기능
- 기본 탑재: `ep1` 콩이와 모찌 1화 v3 (540x960 · 24fps · 1,325프레임 · `p1~p13` 구간 메타)
- 로컬 `.mp4` 드래그/선택 검수 (`URL.createObjectURL`, 서버 업로드 없음)
- `-1f`/`+1f`/`-1s`/`+1s` 이동, 24/30fps 기준 전환, 구간 타임라인 퀵 점프, 키보드(`←`/`→`, `Shift`, `Space`)
- 현재 프레임 썸네일(`canvas`) + 카테고리(구도/색감/동작/기형/효과음/기타) 수정요청 저장(`localStorage`), 수정·삭제
- 요청별 "AI 수정 프롬프트 복사", 영상별 일괄 프롬프트 복사, JSON 내보내기/불러오기(검증 후 병합)

## 개발
```bash
npm install
npm run dev      # 개발 서버
npm test         # 프레임 계산·구간·프롬프트·가져오기 단위 테스트
npm run build    # tsc + vite build → dist/
```

## 에피소드 추가
1. 웹용 영상 인코딩 (예: 540p, 키프레임 12프레임 간격으로 탐색 정확도 확보)
   ```bash
   ffmpeg -i src.mp4 -vf "scale=540:960:flags=lanczos,fps=24" -c:v libx264 -preset slow -crf 27 \
     -maxrate 900k -bufsize 1800k -g 12 -keyint_min 12 -sc_threshold 0 -pix_fmt yuv420p \
     -c:a aac -b:a 96k -movflags +faststart public/videos/<name>.mp4
   ```
2. `scripts/gen-ep1.mjs`를 참고해 구간 메타 JSON(`src/data/<ep>.json`)을 만들고 `src/App.tsx`의 `EPISODES`에 추가합니다.

## ep1 구간 계산
`compose_v3.py`와 같은 방식으로 클립 길이(p1 5.175s, p2~p13 4.25s)에서 0.08s 디졸브를 빼 누적한 시작점을 씁니다. 디졸브 겹침 구간은 다음 구간 시작 프레임부터 다음 구간으로 판정합니다.
