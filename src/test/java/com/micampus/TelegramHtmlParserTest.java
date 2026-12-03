package com.micampus;

import com.micampus.service.TelegramBotService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

@SpringBootTest
class TelegramHtmlParserTest {

    @Autowired
    private TelegramBotService telegramBotService;

    @Test
    void convertsMarkdownToCleanTelegramHtml() {
        String input = """
                ### 1. Plan de rescate
                Vamos a aplicar el **método de la trinchera**:
                * **Apaga el ruido:** usa `NOTA_AC` y *respira*.
                ```java
                int x = 1 * 2;
                ```
                [MiCampus](https://example.com)
                """;

        String html = telegramBotService.markdownToTelegramHtml(input);

        assertTrue(html.contains("<b>1. Plan de rescate</b>"));
        assertTrue(html.contains("<b>método de la trinchera</b>"));
        assertTrue(html.contains("• <b>Apaga el ruido:</b> usa <code>NOTA_AC</code> y <i>respira</i>."));
        assertTrue(html.contains("<pre><code>int x = 1 * 2;</code></pre>"));
        assertTrue(html.contains("<a href=\"https://example.com\">MiCampus</a>"));
        assertFalse(html.contains("**"));
        assertFalse(html.contains("###"));
    }
}
