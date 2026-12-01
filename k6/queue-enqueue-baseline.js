/**
 * 대기열 등록 경로 기준선 측정 — GET /popups/{id} 만 유저당 1회 호출
 * 설계: backend/.claude/plans/queue-enqueue-baseline-measurement.md
 *
 * 모드
 *   fixed: constant-arrival-rate, RATE RPS 로 DURATION 초 유지 (기본 30초)
 *   pilot: ramping-arrival-rate, 0 -> RATE RPS 로 DURATION 초 선형 증가 (기본 600 RPS, 60초)
 *
 * 환경 변수: MODE, BASE_URL, POPUP_ID(필수), RATE, DURATION(초), TOKENS_FILE
 *
 * 실행 예 (보통은 load-test/scripts/run.sh 가 호출한다):
 *   k6 run -e MODE=fixed -e RATE=100 -e POPUP_ID=4 queue-enqueue-baseline.js
 *
 * 토큰이 필요 수보다 적으면 요청을 보내기 전에 실패한다.
 * 중간에 토큰이 떨어지면 같은 유저가 다시 오게 되어 ZSCORE 에서 끝나므로(DB 미접근) 결과가 조용히 오염된다.
 */

import http from 'k6/http';
import { Counter } from 'k6/metrics';
import { SharedArray } from 'k6/data';
import exec from 'k6/execution';

const MODE = __ENV.MODE || 'fixed';
const BASE_URL = __ENV.BASE_URL || 'http://localhost:8080';
const POPUP_ID = __ENV.POPUP_ID;
const RATE = Number(__ENV.RATE || (MODE === 'pilot' ? 600 : 0));
const DURATION = parseInt(__ENV.DURATION || (MODE === 'pilot' ? '60' : '30'), 10);
const TOKENS_FILE = __ENV.TOKENS_FILE || './tokens/enqueue-tokens.json';

if (MODE !== 'fixed' && MODE !== 'pilot') {
  throw new Error(`MODE는 fixed 또는 pilot 이어야 합니다: ${MODE}`);
}
if (!POPUP_ID) {
  throw new Error('POPUP_ID가 필요합니다.');
}
if (!(RATE > 0) || !(DURATION > 0)) {
  throw new Error(`RATE, DURATION은 양수여야 합니다: RATE=${RATE}, DURATION=${DURATION}`);
}

const tokens = new SharedArray('tokens', () => JSON.parse(open(TOKENS_FILE)));

// pilot 은 램프 넓이(삼각형). constant-arrival-rate 는 구간 양 끝에서 이터레이션을 시작해 RATE × DURATION + 1 번 돈다
const REQUIRED_TOKENS = MODE === 'pilot' ? Math.ceil((RATE * DURATION) / 2) + 1 : RATE * DURATION + 1;
if (tokens.length < REQUIRED_TOKENS) {
  throw new Error(`토큰 부족: 필요 ${REQUIRED_TOKENS}개, ${TOKENS_FILE}에 ${tokens.length}개`);
}

const status202 = new Counter('status_202');
const status200 = new Counter('status_200');
const status503 = new Counter('status_503');
const statusOther = new Counter('status_other');
// 램프 반올림 등으로 토큰 범위를 넘은 이터레이션. 요청 없이 끝내고 개수만 남긴다 (0이 아니면 대조에서 경고)
const tokenExhausted = new Counter('token_exhausted');

const scenario = MODE === 'pilot'
  ? {
    executor: 'ramping-arrival-rate',
    startRate: 0,
    timeUnit: '1s',
    stages: [{ target: RATE, duration: `${DURATION}s` }],
    preAllocatedVUs: RATE,
    maxVUs: RATE * 2,
  }
  : {
    executor: 'constant-arrival-rate',
    rate: RATE,
    timeUnit: '1s',
    duration: `${DURATION}s`,
    preAllocatedVUs: RATE,
    maxVUs: RATE * 2,
  };

export const options = {
  scenarios: { enqueue: scenario },
  summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)'],
};

export default function () {
  // VU 는 재사용되므로 __VU 가 아니라 테스트 전체에서 유일한 순번으로 유저를 고른다
  const idx = exec.scenario.iterationInTest;
  if (idx >= tokens.length) {
    tokenExhausted.add(1);
    return;
  }

  const res = http.get(`${BASE_URL}/popups/${POPUP_ID}`, {
    headers: { Authorization: `Bearer ${tokens[idx].token}` },
  });

  if (res.status === 202) {
    status202.add(1);
  } else if (res.status === 200) {
    status200.add(1);
  } else if (res.status === 503) {
    status503.add(1);
  } else {
    statusOther.add(1);
  }
}
