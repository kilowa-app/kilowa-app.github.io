#!/usr/bin/env swift
// German or English left on the French and Italian pages of the built site (_site/fr, _site/it): every text of a page
// (text between tags, alt, title, aria-label, meta description and og/twitter texts, JSON-LD strings) of three words or
// more goes through the Mac's language recognition (NaturalLanguage); German or English with 80 % or more is a finding.
// Besides, any sentence of the German and English pages (eight words or more) found word for word.
// Usage: swift tools/check-language.swift [_site] ; exit 1 on a finding.
import Foundation
import NaturalLanguage

let site = CommandLine.arguments.dropFirst().first ?? "_site"

func pages(_ folder: String) -> [String] {
    let enumerator = FileManager.default.enumerator(atPath: folder)
    return (enumerator?.allObjects as? [String] ?? []).filter { $0.hasSuffix(".html") }.map { "\(folder)/\($0)" }.sorted()
}

func decode(_ text: String) -> String {
    var text = text
    for (entity, value) in ["&amp;": "&", "&quot;": "\"", "&#39;": "'", "&lt;": "<", "&gt;": ">", "&nbsp;": " ",
                            "&rsquo;": "’", "&laquo;": "«", "&raquo;": "»", "&thinsp;": " "] {
        text = text.replacingOccurrences(of: entity, with: value)
    }
    return text
}

/// The texts a reader or a search engine sees.
func texts(_ html: String) -> [String] {
    var result: [String] = []
    func matches(_ pattern: String, _ text: String) -> [String] {
        let regex = try! NSRegularExpression(pattern: pattern, options: [.caseInsensitive, .dotMatchesLineSeparators])
        return regex.matches(in: text, range: NSRange(text.startIndex..., in: text)).compactMap {
            Range($0.range(at: 1), in: text).map { String(text[$0]) }
        }
    }
    // Attributes and meta texts.
    result += matches(#"\s(?:alt|title|aria-label|placeholder)="([^"]+)""#, html)
    result += matches(#"<meta[^>]+(?:name|property)="(?:description|og:title|og:description|twitter:title|twitter:description)"[^>]+content="([^"]+)""#, html)
    // JSON-LD strings.
    for block in matches(#"<script type="application/ld\+json">(.*?)</script>"#, html) {
        result += matches(#""(?:name|description|text|headline|alternateName)"\s*:\s*"([^"]+)""#, block)
    }
    // Text between tags, without scripts and styles; the calculator's script texts too.
    var body = html.replacingOccurrences(of: #"(?s)<style.*?</style>"#, with: " ", options: .regularExpression)
    // The calculator's texts: the values of its object `t`.
    for object in matches(#"var t = \{([^}]*)\}"#, body) {
        result += matches(#":\s*"([^"]*)""#, object)
    }
    body = body.replacingOccurrences(of: #"(?s)<script.*?</script>"#, with: " ", options: .regularExpression)
    body = body.replacingOccurrences(of: #"(?s)<head.*?</head>"#, with: " ", options: .regularExpression)
    result += body.components(separatedBy: CharacterSet(charactersIn: "<>")).enumerated()
        .filter { $0.offset.isMultiple(of: 2) }.map(\.element)
    return result.map { decode($0).trimmingCharacters(in: .whitespacesAndNewlines) }
        .filter { $0.split(separator: " ").count >= 3 }
}

// Sentences of the German and English pages, eight words or more.
var sources: Set<String> = []
for page in pages(site).filter({ !$0.hasPrefix("\(site)/fr/") && !$0.hasPrefix("\(site)/it/") }) {
    for text in texts((try? String(contentsOfFile: page, encoding: .utf8)) ?? "") {
        for sentence in text.components(separatedBy: CharacterSet(charactersIn: ".!?")) {
            let clean = sentence.trimmingCharacters(in: .whitespaces)
            if clean.split(separator: " ").count >= 8 {
                sources.insert(clean)
            }
        }
    }
}

let recognizer = NLLanguageRecognizer()
var findings = 0
print("| Seite | Sprache | Text |\n|---|---|---|")
for page in pages("\(site)/fr") + pages("\(site)/it") {
    let own: NLLanguage = page.hasPrefix("\(site)/fr/") ? .french : .italian
    let html = (try? String(contentsOfFile: page, encoding: .utf8)) ?? ""
    for text in Set(texts(html)) {
        recognizer.reset()
        recognizer.languageConstraints = [.german, .english, own]
        recognizer.processString(text)
        let hypotheses = recognizer.languageHypotheses(withMaximum: 3)
        if let (language, probability) = hypotheses.max(by: { $0.value < $1.value }), language != own,
           probability >= 0.8 {
            findings += 1
            print("| \(page.dropFirst(site.count + 1)) | \(language.rawValue) \(Int(probability * 100)) % | \(text.prefix(90)) |")
        }
        for sentence in sources where text.contains(sentence) {
            findings += 1
            print("| \(page.dropFirst(site.count + 1)) | Satz der de/en-Seite | \(sentence.prefix(90)) |")
        }
    }
}
print("\n\(findings) Befunde")
exit(findings == 0 ? 0 : 1)
