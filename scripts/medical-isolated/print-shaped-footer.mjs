function shapeRtl(text) {
  return text
    .split(" | ")
    .map((part) => {
      const chars = [...part];
      const hasRtl = chars.some((ch) => /[\u0590-\u05FF]/.test(ch));
      return hasRtl ? chars.reverse().join("") : part;
    })
    .reverse()
    .join(" | ");
}

for (const i of [0, 1]) {
  const logical = `מיכל אברהמי | מידע רפואי סודי — לצוות מורשה בלבד | גרסה 2 | עמוד ${i + 1} מתוך 2`;
  console.log("logical", i + 1, logical);
  console.log("shaped ", i + 1, shapeRtl(logical));
}
