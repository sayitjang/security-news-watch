export const defaultNewsSearch = {
  hacking: '해킹 OR 해커 OR 제로데이 OR "긴급 패치" OR KISA OR 디도스 OR "공급망 공격" OR "사이버 공격" OR 사이버공격 OR "보안 취약점" OR zero-day OR hacking OR hackers OR cyberattack',
  malware: "악성코드 OR 랜섬웨어 OR 스미싱 OR 피싱 OR malware OR ransomware OR phishing",
  privacy: '"개인정보 유출" OR 개인정보유출 OR "개인정보가 유출" OR "고객정보 유출" OR "정보 유출" OR "data breach" OR "data breaches" OR "data leak"',
};

export type Category = keyof typeof defaultNewsSearch;

export const securityCoverageTerms: Record<Category, readonly string[]> = {
  hacking: ["사이버 공격", "사이버공격", "사이버 보안", "사이버보안", "보안 취약점", "보안취약점", "침해 사고", "침해사고"],
  malware: ["스미싱", "보이스피싱", "피싱", "phishing"],
  privacy: ["정보 유출", "정보유출", "정보가 유출", "개인정보가 유출", "고객 정보 유출"],
};

function normalize(text: string) {
  return text.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
}

function terms(query: string) {
  return query.replace(/"[^"]*"|\s+OR\s+/gi, (part) => part.startsWith('"') ? part : "\n")
    .split("\n")
    .map((term) => normalize(term.trim().replace(/^"|"$/g, "")))
    .filter(Boolean);
}

export function hasNewsKeywords(query: string) {
  return terms(query).length > 0;
}

export function createNewsMatcher(settings: Record<string, string>) {
  const topics: Category[] = ["privacy", "malware", "hacking"];
  const rules = topics.map((category) => {
    const saved = terms(settings[category] || "");
    const keywords = new Set([
      ...(saved.length ? saved : terms(defaultNewsSearch[category])),
      ...securityCoverageTerms[category],
    ]);
    const patterns = [...keywords].map((term) => {
      const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      // Keep English abbreviations such as KISA from matching inside unrelated words.
      const start = /^[a-z0-9]/.test(term) ? "(?:^|[^a-z0-9])" : "";
      const end = /[a-z0-9]$/.test(term) ? "(?![a-z0-9])" : "";
      return new RegExp(start + escaped + end);
    });
    return { category, patterns };
  });
  return (title: string, description: string) => {
    const fields = [normalize(title), normalize(description)];
    return rules.filter(({ patterns }) => patterns.some((pattern) => fields.some((field) => pattern.test(field))))
      .map(({ category }) => category);
  };
}
