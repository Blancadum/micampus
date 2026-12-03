package com.micampus;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = "micampus.bridge.secret=test-bridge-secret")
@AutoConfigureMockMvc
class InternalBridgeTest {

    @Autowired
    private MockMvc mockMvc;

    @Test
    void rejectsInternalBridgeWithoutSecret() throws Exception {
        mockMvc.perform(post("/api/internal/ioc-bridge")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"nobody@test.local\"}"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void acceptsInternalBridgeWithValidSecret() throws Exception {
        mockMvc.perform(post("/api/internal/ioc-bridge")
                        .header("X-Bridge-Secret", "test-bridge-secret")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"nobody@test.local\",\"grades\":[],\"todos\":[]}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("skipped"));
    }

    @Test
    void rejectsUnknownUserOnInternalAiChat() throws Exception {
        mockMvc.perform(post("/api/internal/ai-chat")
                        .header("X-Bridge-Secret", "test-bridge-secret")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"unknown-user@test.local\",\"prompt\":\"hola\"}"))
                .andExpect(status().isForbidden());
    }

    @Test
    void rejectsBlankPromptOnInternalAiChat() throws Exception {
        mockMvc.perform(post("/api/internal/ai-chat")
                        .header("X-Bridge-Secret", "test-bridge-secret")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"prompt\":\"  \"}"))
                .andExpect(status().isBadRequest());
    }
}
