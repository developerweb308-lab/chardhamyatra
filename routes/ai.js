const express = require('express');
const router = express.Router();

router.post('/chat', async (req, res) => {
  const { messages } = req.body;
  if (!messages || !Array.isArray(messages)) {
    return res.status(400).json({ success: false, message: 'messages array required' });
  }

  const ANTHROPIC_KEY = process.env.ANTHROPIC_API_KEY;

  if (!ANTHROPIC_KEY) {
    const mocks = [
      'Namaste! The best time to visit is May-June or September-October. Shall I help you choose a package? 🙏',
      'Kedarnath requires a 16 km trek from Gaurikund, or you can take a helicopter. Our Luxury package includes the helicopter!',
      'Pack warm layers, rain gear, sturdy shoes, and sunscreen. We send a full packing guide 7 days before departure. 🏔️',
      'Senior pilgrims can use ponies (ghodi) or palanquins (doli) for the treks. We arrange everything — just let us know!',
    ];
    return res.json({ success: true, reply: mocks[Math.floor(Math.random() * mocks.length)] });
  }

  try {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': ANTHROPIC_KEY,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 300,
        system: 'You are Divya, a warm Char Dham Yatra guide. Help pilgrims plan their trip to Yamunotri, Gangotri, Kedarnath, Badrinath. Be concise, warm, helpful. Best season: May-Nov.',
        messages: messages.slice(-10),
      }),
    });
    const data = await response.json();
    res.json({ success: true, reply: data.content?.[0]?.text || 'Please call us at +91 98765 43210. 🙏' });
  } catch (err) {
    res.status(500).json({ success: false, message: 'AI error' });
  }
});

module.exports = router;