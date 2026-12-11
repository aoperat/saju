// --- 에러 타입 정의 ---
export const API_ERROR = {
  QUOTA_EXCEEDED: 'QUOTA_EXCEEDED',    // 할당량 초과 (429)
  RATE_LIMIT: 'RATE_LIMIT',            // 요청 제한
  INVALID_KEY: 'INVALID_KEY',          // API 키 오류 (401)
  SERVER_ERROR: 'SERVER_ERROR',        // 서버 오류 (500)
  NETWORK_ERROR: 'NETWORK_ERROR',      // 네트워크 오류
  UNKNOWN: 'UNKNOWN',                  // 알 수 없는 오류
};

// --- OpenAI API 호출 ---
export const callOpenAI = async (prompt) => {
  const isDev = import.meta.env.DEV;
  const apiKey = import.meta.env.VITE_OPENAI_API_KEY;

  try {
    let response;

    if (isDev && apiKey) {
      // 개발 환경: 직접 API 호출
      response = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: "gpt-4o-mini",
          messages: [
            {
              role: "system",
              content: `당신은 전문 사주명리학자입니다. 사주팔자를 분석하여 운세를 해석해주세요.
              답변은 한국어로 하고, 따뜻하고 긍정적인 톤을 유지하면서도 현실적인 조언을 해주세요.
              전통적인 사주명리학의 용어를 적절히 사용하되, 이해하기 쉽게 설명해주세요.
              각 운세 항목은 2-3문장으로 간결하게 작성해주세요.`,
            },
            { role: "user", content: prompt },
          ],
          temperature: 0.7,
          max_tokens: 4096,
        }),
      });
    } else {
      // 프로덕션 환경: 서버리스 함수 사용
      response = await fetch("/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ prompt }),
      });
    }

    const data = await response.json();

    if (!response.ok) {
      console.error("OpenAI API Error:", data);

      // HTTP 상태 코드에 따른 에러 분류
      if (response.status === 429) {
        return { error: API_ERROR.QUOTA_EXCEEDED };
      } else if (response.status === 401) {
        return { error: API_ERROR.INVALID_KEY };
      } else if (response.status >= 500) {
        return { error: API_ERROR.SERVER_ERROR };
      }
      return { error: API_ERROR.UNKNOWN };
    }

    return { content: data.choices[0].message.content };
  } catch (error) {
    console.error("OpenAI API Error:", error);
    return { error: API_ERROR.NETWORK_ERROR };
  }
};




