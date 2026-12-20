require('dotenv').config()
const {GoogleGenAI} = require("@google/genai")
const ai = new GoogleGenAI({apiKey:process.env.GEMINI_API_KEY})

function normalize(vector)
{
    let sum = 0
    for (const v of vector) {
        sum += v * v
    }
    const length = Math.sqrt(sum)
    if (length === 0) return vector

    const result = []
    for (const v of vector) {
        result.push(v / length)
    }
    return result
}
async function embded(text,taskType){
const response = await ai.models.embedContent({
        model:"gemini-embedding-001",
        contents:text,
        config:{
            taskType: taskType,
            outputDimensionality: 768
        }
    })
    return normalize(response.embeddings[0].values)
}

function cleantext(post){
    let text = post.title
    if (post.body) {
        text = text + "\n\n" + post.body
    }
    return text
}
module.exports={embded,cleantext}
