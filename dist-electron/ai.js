"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AIService = void 0;
const questionDetector_1 = require("./questionDetector");
// Order of fallback vision models to try if primary model hits rate limits or quota errors
const FALLBACK_MODELS = [
    'google/gemini-2.5-flash',
    'openai/gpt-4o-mini',
    'google/gemini-flash-1.5',
    'meta-llama/llama-3.2-11b-vision-instruct:free',
    'google/gemini-2.0-flash-exp:free',
    'qwen/qwen-2-vl-72b-instruct:free',
];
class AIService {
    getApiKey(customKey) {
        return customKey || process.env.OPENROUTER_API_KEY;
    }
    getModel(customModel) {
        return customModel || process.env.OPENROUTER_MODEL || 'google/gemini-2.5-flash';
    }
    /**
     * Helper method to delay execution (useful for backoff)
     */
    delay(ms) {
        return new Promise((resolve) => setTimeout(resolve, ms));
    }
    /**
     * Performs an API request to OpenRouter with automatic rate-limit retry
     * and fallback model failover if a model is rate-limited (HTTP 429, 402, 503, etc.).
     */
    async postToOpenRouter(apiKey, primaryModel, payloadMessages) {
        // Build priority model list: primary model first, followed by fallbacks without duplicates
        const modelsToTry = [
            primaryModel,
            ...FALLBACK_MODELS.filter((m) => m !== primaryModel),
        ];
        let lastError = null;
        for (let i = 0; i < modelsToTry.length; i++) {
            const currentModel = modelsToTry[i];
            let attempts = 0;
            const maxAttemptsPerModel = 2;
            while (attempts < maxAttemptsPerModel) {
                attempts++;
                try {
                    console.log(`[AIService] Calling OpenRouter with model: ${currentModel} (attempt ${attempts})`);
                    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
                        method: 'POST',
                        headers: {
                            Authorization: `Bearer ${apiKey}`,
                            'Content-Type': 'application/json',
                            'HTTP-Referer': 'https://screencapture-utility.app',
                            'X-Title': 'ScreenCapture Utility',
                        },
                        body: JSON.stringify({
                            model: currentModel,
                            max_tokens: 8192,
                            messages: payloadMessages,
                        }),
                    });
                    if (response.ok) {
                        const data = (await response.json());
                        if (data.choices && data.choices.length > 0) {
                            return data;
                        }
                        throw new Error('OpenRouter returned an empty choices array.');
                    }
                    let errorMsg = `HTTP ${response.status}: ${response.statusText}`;
                    try {
                        const errData = await response.json();
                        if (errData?.error?.message)
                            errorMsg = errData.error.message;
                    }
                    catch {
                        // ignore JSON parse failure on error body
                    }
                    const isRateLimitOrQuota = response.status === 429 ||
                        response.status === 402 ||
                        response.status === 500 ||
                        response.status === 502 ||
                        response.status === 503 ||
                        response.status === 504 ||
                        /rate|limit|quota|exceeded|busy|overloaded|free/i.test(errorMsg);
                    lastError = new Error(`Model ${currentModel} error: ${errorMsg}`);
                    if (isRateLimitOrQuota) {
                        console.warn(`[AIService] ${currentModel} hit rate limit / quota (${errorMsg}). Attempting fallback.`);
                        // Wait 1000ms before retrying or switching model
                        await this.delay(1000);
                        if (attempts < maxAttemptsPerModel) {
                            continue; // retry current model once
                        }
                        break; // move to next model in loop
                    }
                    else {
                        // Non-transient error (e.g. invalid auth), throw immediately
                        throw lastError;
                    }
                }
                catch (err) {
                    lastError = err instanceof Error ? err : new Error(String(err));
                    if (/rate|limit|quota|exceeded|busy|overloaded/i.test(lastError.message)) {
                        await this.delay(1000);
                        if (attempts < maxAttemptsPerModel)
                            continue;
                        break;
                    }
                    // If network error, try backoff or next model
                    await this.delay(1000);
                    break;
                }
            }
        }
        throw lastError || new Error('All model options exhausted due to API rate limits or errors.');
    }
    /**
     * Extracts JSON from a string that may contain markdown code fences,
     * with fallback repair for truncated or incomplete JSON objects.
     */
    extractAndParseJson(text) {
        let cleanText = text.trim();
        // Strip markdown code fences if present
        const fenceMatch = cleanText.match(/```(?:json)?\s*([\s\S]*?)```/);
        if (fenceMatch) {
            cleanText = fenceMatch[1].trim();
        }
        else {
            const firstBrace = cleanText.indexOf('{');
            const lastBrace = cleanText.lastIndexOf('}');
            if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
                cleanText = cleanText.slice(firstBrace, lastBrace + 1);
            }
        }
        // Attempt direct parse first
        try {
            return JSON.parse(cleanText);
        }
        catch {
            // Direct parse failed, attempt JSON repair / sanitization
        }
        // Try auto-closing open quotes, brackets, and braces if truncated
        let repairedText = cleanText;
        if (!repairedText.endsWith('}')) {
            // Count open vs close braces/quotes
            const openBraces = (repairedText.match(/\{/g) || []).length;
            const closeBraces = (repairedText.match(/\}/g) || []).length;
            const quoteCount = (repairedText.match(/"/g) || []).length;
            if (quoteCount % 2 !== 0) {
                repairedText += '"';
            }
            for (let b = 0; b < openBraces - closeBraces; b++) {
                repairedText += '}';
            }
            try {
                return JSON.parse(repairedText);
            }
            catch {
                // Repair failed
            }
        }
        // Fallback extraction via regex regex parsing if JSON format is completely broken
        const answerMatch = text.match(/"answer"\s*:\s*"([\s\S]*?)"(?=\s*,\s*"|\s*\}|$)/);
        const summaryMatch = text.match(/"summary"\s*:\s*"([\s\S]*?)"(?=\s*,\s*"|\s*\}|$)/);
        const extractedTextMatch = text.match(/"extractedText"\s*:\s*"([\s\S]*?)"(?=\s*,\s*"|\s*\}|$)/);
        const typeMatch = text.match(/"aiClassifiedType"\s*:\s*"([\s\S]*?)"(?=\s*,\s*"|\s*\}|$)/);
        let answer = answerMatch ? answerMatch[1].replace(/\\n/g, '\n').replace(/\\"/g, '"') : '';
        let summary = summaryMatch ? summaryMatch[1].replace(/\\"/g, '"') : '';
        let extractedText = extractedTextMatch ? extractedTextMatch[1] : '';
        let aiClassifiedType = typeMatch ? typeMatch[1] : 'general';
        // If answer couldn't be parsed from JSON at all, use the raw response as the answer
        if (!answer && text.length > 20) {
            answer = text.replace(/```(?:json)?/g, '').replace(/```/g, '').trim();
            summary = 'Analysis Answer';
        }
        if (answer) {
            return {
                answer,
                summary: summary || 'Screenshot Analysis',
                keyPoints: [],
                aiClassifiedType,
                extractedText,
            };
        }
        throw new Error('Could not parse the AI response as JSON. Please try again.');
    }
    /**
     * Sends the base64 captured screenshot to OpenRouter's vision chat completions API
     * and requests a structured JSON analysis.
     *
     * @param base64Image Data URL or raw base64 string of the captured screen.
     */
    async analyzeScreenshot(base64Image, customSettings) {
        const apiKey = this.getApiKey(customSettings?.apiKey);
        const modelId = this.getModel(customSettings?.model);
        if (!apiKey || apiKey.trim() === '') {
            throw new Error('OPENROUTER_API_KEY is not configured. Please add your key to Settings or your .env file.');
        }
        // Standardize: always pass a full data URL so models can detect the MIME type
        const dataUrl = base64Image.startsWith('data:')
            ? base64Image
            : `data:image/png;base64,${base64Image}`;
        const defaultPrompt = `You are an intelligent study assistant. Your task is to analyze the provided screenshot and output a structured JSON response.

First, detect whether the screenshot contains a question or is general content.
Valid classifications for 'aiClassifiedType':
- 'direct_question': A standard question (e.g. essay questions, conceptual questions, direct prompts).
- 'mcq': Multiple-choice question with options.
- 'fill_in_the_blank': Text containing blanks like ___ or empty spaces to fill.
- 'problem_solving': Numerical or math problems requiring calculations.
- 'interview_question': Conceptual or practical interview question.
- 'exam_question': Structured exam or test papers style question.
- 'programming': Coding prompt, code syntax questions, compiler issues, code output predictions.
- 'general': Standard content, text snippets, diagrams, or pages without questions.

AI BEHAVIOR RULES:
1. If you classify the screenshot as a question (any type other than 'general'):
   - Answer the question directly at the very beginning of the "answer" field.
   - Show the final direct answer first (e.g. under a "### Direct Answer" markdown header).
   - Follow that with a detailed "### Explanation" section.
   - Follow that with a step-by-step "### Reasoning" or "### Steps" section.
   - If MCQ: Identify the correct option immediately and explain why it is correct and others are incorrect.
   - If Programming: Provide a clear explanation of the code, followed by the solution code block using markdown formatting.
   - If Numerical: Solve step-by-step showing formulas and intermediate calculations.
2. If general content ('general'):
   - Follow standard behavior: explain the content clearly, summarize, and outline key points.

3. Extract and OCR all text readable from the screenshot and populate it into the "extractedText" field.

IMPORTANT: Respond ONLY with a valid JSON response — no markdown code fences, no text outside the JSON.
The JSON must have exactly these fields:
{
  "extractedText": "All text extracted from the screenshot",
  "aiClassifiedType": "direct_question | mcq | fill_in_the_blank | problem_solving | interview_question | exam_question | programming | general",
  "summary": "A short, descriptive title (3-5 words maximum) identifying the main topic/subject of the content, for example: 'Programming Languages MCQ', 'SQL Query Question', 'JavaScript Function Analysis', or 'Accounting Theory Question'. Do NOT write a sentence, and do NOT use filler words like 'This screenshot contains...' or 'A screenshot of...'.",
  "keyPoints": ["point 1", "point 2", "point 3"],
  "answer": "A detailed explanation formatted with Markdown. Use newlines and markdown headers for formatting."
}`;
        const messagesPayload = [
            {
                role: 'user',
                content: [
                    {
                        type: 'image_url',
                        image_url: { url: dataUrl },
                    },
                    {
                        type: 'text',
                        text: defaultPrompt,
                    },
                ],
            },
        ];
        try {
            const data = await this.postToOpenRouter(apiKey, modelId, messagesPayload);
            const rawContent = data.choices[0].message?.content ?? '';
            if (!rawContent) {
                throw new Error('OpenRouter returned an empty response.');
            }
            // Parse JSON with robust recovery
            const parsedJson = this.extractAndParseJson(rawContent);
            // Run rule-based detection on the OCR text, falling back to AI classification
            const extractedText = parsedJson.extractedText || '';
            const aiFallbackType = parsedJson.aiClassifiedType || 'general';
            const finalDetectedType = questionDetector_1.QuestionDetector.detect(extractedText, aiFallbackType);
            // Sanitize keyPoints: filter out non-strings
            const sanitizedKeyPoints = Array.isArray(parsedJson.keyPoints)
                ? parsedJson.keyPoints.filter((p) => typeof p === 'string')
                : [];
            const result = {
                answer: parsedJson.answer || 'No answer generated.',
                summary: parsedJson.summary || 'Screenshot Analysis',
                keyPoints: sanitizedKeyPoints,
                detectedType: finalDetectedType,
            };
            return result;
        }
        catch (error) {
            console.error('[AIService] Error:', error?.message ?? error);
            throw new Error(error?.message || 'An unexpected error occurred during analysis.');
        }
    }
    /**
     * Continues the conversation about the screenshot.
     * Sends the full array of messages to OpenRouter.
     *
     * @param messages - Complete message list, with structure { role: string, content: string | array }
     * @param customSettings - Overrides for api key and model
     */
    async chatFollowUp(messages, customSettings) {
        const apiKey = this.getApiKey(customSettings?.apiKey);
        const modelId = this.getModel(customSettings?.model);
        if (!apiKey || apiKey.trim() === '') {
            throw new Error('OPENROUTER_API_KEY is not configured. Please configure it in Settings or your .env file.');
        }
        const payloadMessages = [
            {
                role: 'system',
                content: `You are a helpful AI study assistant continuing a conversation about a previously analyzed screenshot.
CRITICAL RULES FOR FOLLOW-UP RESPONSES:
- NEVER respond with JSON. JSON was only for the initial analysis.
- Always respond in clear, well-formatted Markdown.
- Use headers (##, ###), bullet points, numbered lists, and code blocks (triple backticks with language) where appropriate.
- For code examples: use proper markdown code fences like \`\`\`html, \`\`\`python, \`\`\`javascript etc.
- Keep responses concise, readable, and pedagogically helpful.
- If asked for an example, provide a real, working example with explanation.`,
            },
            ...messages,
        ];
        try {
            const data = await this.postToOpenRouter(apiKey, modelId, payloadMessages);
            const content = data.choices[0].message?.content ?? '';
            return content;
        }
        catch (error) {
            console.error('[AIService] Chat error:', error?.message ?? error);
            throw new Error(error?.message || 'An unexpected error occurred during chat follow-up.');
        }
    }
}
exports.AIService = AIService;
