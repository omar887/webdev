const { GoogleGenAI } = require("@google/genai")

async function generateText(instruction, input) {
    if (!process.env.GEMINI_API_KEY?.trim()) {
        throw Object.assign(new Error("AI is not configured"), { aiStatus: 503 })
    }

    try {
        const gemini = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY })
        const plainText = " Reply in plain text only. Skip Markdown, headings, bullet points and introductory labels."
        const response = await gemini.models.generateContent({
            model: process.env.GEMINI_MODEL || "gemini-3.8-flash",
            config: { systemInstruction: instruction + plainText, httpOptions: { timeout: 45000 } },
            contents: JSON.stringify(input)
        })
        const text = response.text?.trim()
        if (!text) throw new Error("Empty response")
        return text
    } catch {
        throw Object.assign(new Error("AI could not generate a response. Please try again."), { aiStatus: 502 })
    }
}

module.exports = { generateText }
