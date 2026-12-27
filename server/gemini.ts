import { GoogleGenAI } from '@google/genai';
import type { GroceryCategory, GroceryItem } from '../src/shared/types.js';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const MODEL = 'gemini-helium';

export function hasGeminiKey(): boolean {
  return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);
}

export interface AssistantActionResult {
  reply: string;
  action:
    | { type: 'none' }
    | {
        type: 'add_grocery';
        name: string;
        category: GroceryCategory;
        quantity: number;
        unit: string;
        days_until_expiry: number;
        estimated_cost: number;
      }
    | {
        type: 'add_shopping';
        name: string;
        category: GroceryCategory;
        quantity: number;
        unit: string;
        estimated_cost: number;
      }
    | {
        type: 'consume_grocery';
        name: string;
      };
}

export async function runKitchenAssistant(
  userMessage: string,
  inventory: GroceryItem[]
): Promise<AssistantActionResult> {
  if (!hasGeminiKey()) {
    throw new Error('GEMINI_API_KEY is not configured in the server environment.');
  }

  const compactInventory = inventory.slice(0, 30).map((i) => ({
    name: i.name,
    qty: `${i.quantity} ${i.unit}`,
    category: i.category,
    days_left: i.days_until_expiry,
  }));

  const interaction = await ai.interactions.create({
    model: MODEL,
    system_instruction: `You are FreshSense AI, a concise, practical smart kitchen assistant.
You have the user's live grocery inventory below.
When the user asks to add a grocery item to the fridge/pantry (e.g. "add milk", "bought 2 avocados"), return action.type = "add_grocery" with sensible defaults (e.g. milk -> Dairy & Eggs, 1 carton, 7 days_until_expiry, $4.79).
When they ask to add something to the shopping list, return action.type = "add_shopping".
When they say they finished or used up an item, return action.type = "consume_grocery" with the closest matching name.
Otherwise return action.type = "none" and give a crisp, helpful response grounded in their real inventory (prioritizing items with lowest days_left).
Keep replies friendly, clear, and concise (2-4 sentences). Do not use markdown code blocks.`,
    input: `Current inventory (JSON): ${JSON.stringify(compactInventory)}\n\nUser message: ${userMessage}`,
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          reply: { type: 'string' },
          action: {
            type: 'object',
            properties: {
              type: {
                type: 'string',
                enum: ['none', 'add_grocery', 'add_shopping', 'consume_grocery'],
              },
              name: { type: 'string' },
              category: {
                type: 'string',
                enum: [
                  'Produce',
                  'Dairy & Eggs',
                  'Proteins',
                  'Pantry',
                  'Bakery',
                  'Beverages',
                  'Frozen',
                  'Herbs & Spices',
                ],
              },
              quantity: { type: 'number' },
              unit: { type: 'string' },
              days_until_expiry: { type: 'number' },
              estimated_cost: { type: 'number' },
            },
            required: ['type'],
          },
        },
        required: ['reply', 'action'],
      },
    },
  });

  const text = interaction.output_text?.trim() || '';
  if (!text) {
    throw new Error('Empty response received from Gemini assistant.');
  }
  return JSON.parse(text) as AssistantActionResult;
}

export async function analyzeFoodImageWithGemini(
  base64Data: string,
  mimeType: string,
  mode: 'groceries' | 'calories' | 'freshness'
): Promise<Record<string, unknown>> {
  if (!hasGeminiKey()) {
    throw new Error('GEMINI_API_KEY is not configured in the server environment.');
  }

  if (mode === 'groceries') {
    const interaction = await ai.interactions.create({
      model: MODEL,
      input: [
        { type: 'image', mime_type: mimeType, data: base64Data },
        {
          type: 'text',
          text: 'List the visible grocery or produce items in this photo. Estimate typical shelf life days in a home refrigerator and a realistic US grocery price.',
        },
      ],
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            items: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  name: { type: 'string' },
                  category: {
                    type: 'string',
                    enum: [
                      'Produce',
                      'Dairy & Eggs',
                      'Proteins',
                      'Pantry',
                      'Bakery',
                      'Beverages',
                      'Frozen',
                      'Herbs & Spices',
                    ],
                  },
                  quantity: { type: 'number' },
                  unit: { type: 'string' },
                  estimated_days_fresh: { type: 'number' },
                  estimated_cost: { type: 'number' },
                },
                required: ['name', 'category', 'quantity', 'unit', 'estimated_days_fresh', 'estimated_cost'],
              },
            },
            summary: { type: 'string' },
          },
          required: ['items', 'summary'],
        },
      },
    });
    return JSON.parse(interaction.output_text || '{"items":[],"summary":""}');
  }

  if (mode === 'calories') {
    const interaction = await ai.interactions.create({
      model: MODEL,
      input: [
        { type: 'image', mime_type: mimeType, data: base64Data },
        {
          type: 'text',
          text: 'Identify each visible food component in this meal photo and estimate its portion size, calories, protein_g, carbs_g, and fat_g. Remind that values are visual estimates.',
        },
      ],
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            meal_name: { type: 'string' },
            items: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  name: { type: 'string' },
                  portion: { type: 'string' },
                  calories: { type: 'number' },
                  protein_g: { type: 'number' },
                  carbs_g: { type: 'number' },
                  fat_g: { type: 'number' },
                },
                required: ['name', 'portion', 'calories'],
              },
            },
            notes: { type: 'string' },
          },
          required: ['meal_name', 'items', 'notes'],
        },
      },
    });
    return JSON.parse(interaction.output_text || '{"meal_name":"Meal Estimate","items":[],"notes":""}');
  }

  const interaction = await ai.interactions.create({
    model: MODEL,
    input: [
      { type: 'image', mime_type: mimeType, data: base64Data },
      {
        type: 'text',
        text: 'Inspect the visible fruits or vegetables for visual freshness cues (color, firmness signs, bruising, wilting, spots). Note clearly that visual inspection cannot replace food safety checks.',
      },
    ],
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          produce_detected: { type: 'string' },
          visual_assessment: { type: 'string', enum: ['Fresh', 'Use Soon', 'Check Closely', 'Unclear'] },
          confidence_note: { type: 'string' },
          estimated_days_remaining: { type: 'number' },
          observations: { type: 'array', items: { type: 'string' } },
          storage_tip: { type: 'string' },
        },
        required: [
          'produce_detected',
          'visual_assessment',
          'confidence_note',
          'estimated_days_remaining',
          'observations',
          'storage_tip',
        ],
      },
    },
  });
  return JSON.parse(interaction.output_text || '{}');
}
