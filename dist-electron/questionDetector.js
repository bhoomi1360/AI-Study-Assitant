"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.QuestionDetector = void 0;
class QuestionDetector {
    /**
     * Evaluates rule-based question detection on extracted text, and falls back to
     * AI classification if rule-based checks are inconclusive.
     *
     * @param text The OCR extracted text from the screenshot
     * @param aiFallback The AI classification fallback
     */
    static detect(text, aiFallback) {
        if (!text || text.trim() === '') {
            return aiFallback;
        }
        const cleanedText = text.trim();
        // 1. Check for Programming Questions (code blocks, language keywords in context, coding prompt keywords)
        const programmingKeywords = [
            /\bfunction\b/i, /\bpublic static void\b/i, /\bdef \w+\(/i, /\bclass \w+\b/i,
            /\bconst \w+\s*=\s*(?:=>|\(.*?\)\s*=>)/, /\bimport \w+ from\b/i,
            /\bwrite a (?:program|function|script|code)\b/i, /\bcompile error\b/i,
            /\btime complexity\b/i, /\bspace complexity\b/i, /\boutput of\b/i
        ];
        if (programmingKeywords.some(regex => regex.test(cleanedText))) {
            return 'programming';
        }
        // 2. Check for Multiple-Choice Questions (MCQ patterns: A) B) C) D) or A. B. C. D. or [A] [B] [C] [D])
        const mcqPatterns = [
            /\b[A-D]\)\s+/i,
            /\b[a-d]\)\s+/i,
            /\b[A-D]\.\s+/i,
            /\b[a-d]\.\s+/i,
            /\[[A-D]\]/i,
            /\[[a-d]\]/i,
            /\b(?:option|choice)\s+[A-D]\b/i
        ];
        if (mcqPatterns.some(regex => regex.test(cleanedText))) {
            return 'mcq';
        }
        // 3. Check for Fill in the Blank (e.g. _______ or blanks)
        const fillBlankPatterns = [
            /__{3,}/, // 3 or more underscores
            /\.\.\.\.\.\./, // 6 or more dots
            /\bfill in the (?:blank|blanks)\b/i
        ];
        if (fillBlankPatterns.some(regex => regex.test(cleanedText))) {
            return 'fill_in_the_blank';
        }
        // 4. Check for Numerical/Problem Solving Questions (calculate, evaluate, solve, equations)
        const mathKeywords = [
            /\bcalculate\b/i, /\bsolve\b/i, /\bevaluate\b/i, /\bfind the value of\b/i,
            /\bcompute\b/i, /\bintegrate\b/i, /\bderive\b/i,
            /\b[x-z]\s*[\+\-\*\/=]\s*\d+\b/, // simple equations like x + 2 = 5
            /\bmath\b/i, /\balgebra\b/i, /\bgeometry\b/i, /\bcalculus\b/i
        ];
        if (mathKeywords.some(regex => regex.test(cleanedText))) {
            return 'problem_solving';
        }
        // 5. Check for General Questions (ends with ?, or starts with question words/verbs)
        const questionKeywords = [
            /\bwhat\b/i, /\bwhy\b/i, /\bhow\b/i, /\bwhich\b/i, /\bwhen\b/i, /\bwhere\b/i,
            /\bexplain\b/i, /\bdefine\b/i, /\bdiscuss\b/i, /\bdescribe\b/i, /\bidentify\b/i,
            /\bstate\b/i, /\bcompare\b/i, /\bcontrast\b/i, /\bwho\b/i, /\bis there\b/i,
            /\bare there\b/i, /\bdo you\b/i, /\bdoes it\b/i, /\bcan you\b/i
        ];
        const endsWithQuestionMark = cleanedText.includes('?');
        const hasQuestionKeyword = questionKeywords.some(regex => regex.test(cleanedText));
        if (endsWithQuestionMark || hasQuestionKeyword) {
            if (aiFallback === 'exam_question' || aiFallback === 'interview_question') {
                return aiFallback;
            }
            return 'direct_question';
        }
        // 6. Fall back to AI classification when rule-based indicators are uncertain or missing
        return aiFallback;
    }
}
exports.QuestionDetector = QuestionDetector;
