const express = require('express');
const { Distress, User } = require('../models');
const { auth } = require('../middleware');
const { asyncHandler, AppError } = require('../middleware/errorHandler');
const { formatResponse } = require('../utils/helpers');

const router = express.Router();

// POST /ai/analyze-distress - Analyze distress call with AI
router.post(
  '/analyze-distress',
  auth,
  asyncHandler(async (req, res) => {
    const { distressId, image, description, location } = req.body;

    if (!description) {
      throw new AppError('Description is required', 400);
    }

    // Get user's previous distress history
    const previousDistresses = await Distress.find({
      userId: req.userId,
      status: 'completed',
    })
      .sort({ createdAt: -1 })
      .limit(5)
      .select('description animalType aiResponse createdAt');

    // Find similar cases from all completed distresses
    // In production, this would use vector similarity search
    const similarCases = await Distress.find({
      status: 'completed',
      _id: { $ne: distressId },
    })
      .sort({ createdAt: -1 })
      .limit(100)
      .select('description animalType aiResponse userId createdAt')
      .populate('userId', 'phone');

    // Simulate AI analysis (in production, call actual AI service)
    const aiAnalysis = await analyzeWithAI({
      image,
      description,
      previousDistresses,
      similarCases,
    });

    // Update the distress record with AI response
    if (distressId) {
      await Distress.findByIdAndUpdate(distressId, {
        aiResponse: {
          similarCases: aiAnalysis.similarCases,
          immediateGuidance: aiAnalysis.guidance,
          severity: aiAnalysis.severity,
          previousContactReference: aiAnalysis.previousContact,
          analyzedAt: new Date(),
        },
      });
    }

    res.json(
      formatResponse(true, 'AI analysis completed', {
        analysis: {
          severity: aiAnalysis.severity,
          guidance: aiAnalysis.guidance,
          similarCases: aiAnalysis.similarCases.map((c) => ({
            summary: c.summary,
            similarity: c.similarity,
          })),
          previousContact: aiAnalysis.previousContact,
        },
      })
    );
  })
);

// Simulated AI analysis function
// In production, this would call an actual LLM API
async function analyzeWithAI({ image, description, previousDistresses, similarCases }) {
  // Keywords for severity detection
  const criticalKeywords = ['bleeding', 'unconscious', 'not breathing', 'seizure', 'poison', 'hit by car'];
  const highKeywords = ['broken', 'fracture', 'severe pain', 'vomiting blood', 'difficulty breathing'];
  const mediumKeywords = ['limping', 'not eating', 'diarrhea', 'vomiting', 'swelling'];

  const descLower = description.toLowerCase();

  // Determine severity
  let severity = 'low';
  if (criticalKeywords.some((k) => descLower.includes(k))) {
    severity = 'critical';
  } else if (highKeywords.some((k) => descLower.includes(k))) {
    severity = 'high';
  } else if (mediumKeywords.some((k) => descLower.includes(k))) {
    severity = 'medium';
  }

  // Generate guidance based on severity
  const guidanceMap = {
    critical: `URGENT: This appears to be a critical emergency.
- Keep the animal as still as possible
- Do not attempt to move them unless absolutely necessary
- Apply gentle pressure to any bleeding wounds with a clean cloth
- Keep the animal warm with a blanket
- Do not give any food or water
- A vet is being contacted immediately`,

    high: `This appears to be a serious situation requiring prompt attention.
- Keep the animal calm and in a quiet space
- Do not manipulate any suspected broken bones
- Monitor their breathing
- Keep them comfortable and warm
- Avoid giving medication without vet guidance
- Help is on the way`,

    medium: `This requires veterinary attention soon.
- Keep the animal comfortable
- Monitor their symptoms
- Note any changes in behavior
- Keep fresh water available
- Avoid sudden movements or stress
- A vet will assess the situation shortly`,

    low: `While this doesn't appear immediately critical, veterinary consultation is recommended.
- Keep observing the animal
- Note any symptom changes
- Ensure they have access to water
- Keep them in a calm environment
- A vet can provide proper guidance`,
  };

  // Find similar cases (simple keyword matching - in production use embeddings)
  const matchedCases = similarCases
    .filter((c) => {
      const caseDesc = c.description.toLowerCase();
      const words = descLower.split(' ').filter((w) => w.length > 3);
      return words.some((w) => caseDesc.includes(w));
    })
    .slice(0, 3)
    .map((c, index) => ({
      caseId: c._id,
      summary: `Similar case: ${c.description.substring(0, 100)}...`,
      similarity: 0.9 - index * 0.1,
      contactPhone: c.userId?.phone,
    }));

  // Check for previous contact reference
  let previousContact = null;
  if (matchedCases.length > 0 && matchedCases[0].contactPhone) {
    previousContact = `A similar case was handled before. Previous owner contact: ${matchedCases[0].contactPhone}`;
  }

  return {
    severity,
    guidance: guidanceMap[severity],
    similarCases: matchedCases,
    previousContact,
  };
}

// GET /ai/history - Get AI question history for user
router.get(
  '/history',
  auth,
  asyncHandler(async (req, res) => {
    const distresses = await Distress.find({
      userId: req.userId,
      'aiResponse.analyzedAt': { $exists: true },
    })
      .sort({ createdAt: -1 })
      .select('description aiResponse createdAt');

    const aiHistory = distresses.map((d) => ({
      id: d._id,
      question: d.description,
      response: d.aiResponse,
      date: d.createdAt,
    }));

    res.json(
      formatResponse(true, 'AI history retrieved', {
        history: aiHistory,
      })
    );
  })
);

module.exports = router;
