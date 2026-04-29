# Translate Studio by Sapa

문맥과 톤, 사용 목적을 함께 고려해 세 가지 번역 방향을 제안하는 미래형 AI 번역 스튜디오입니다.

## 실행 방법

1. 필요하면 [`.env.example`](./.env.example)을 참고해 `.env` 파일을 만듭니다.
2. 아래 명령으로 서버를 실행합니다.

```powershell
node server.js
```

3. 브라우저에서 `http://localhost:3000`을 엽니다.

## 실시간 AI 번역 연결

- `OPENAI_API_KEY`를 설정하면 `/api/translate`가 OpenAI Responses API를 사용합니다.
- 키가 없으면 큐레이션된 데모 응답과 톤별 추천 카드가 표시됩니다.

## 포함 내용

- 미래지향적 브랜드/히어로 UI
- 상황 기반 번역 워크스페이스
- 톤별 번역 추천 카드 전환
- 샘플 프롬프트 버튼
- API 연동이 가능한 경량 Node 서버
