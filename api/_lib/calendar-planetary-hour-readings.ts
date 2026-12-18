import type { HourRuler } from "../../src/shared/features/calendar/calendarPlanetaryHours.js";

// Verbatim Calendar readings, 2026-12-16. The hour ruler and contact together
// identify a passage. Never substitute names, signs or a different angle.
export const planetaryHourReadings = {
  introduction: "You can work with any of the seven planets every day of the week. Choose a planetary hour based on what you’d like to accomplish or manifest. To work with a planet on both its day and hour, schedule your ritual during the first or eighth planetary hour, counting from sunrise.",
  scheduleTitle: "Suggested Activities",
  ritualTitle: "Ritual & Manifestation",
  timingTitle: "Timing Guidance",
  rulers: {
    "Sun": {
      "preview": "Schedule activities that increase your visibility, build your self-confidence or restore your vitality.",
      "schedule": "Schedule a meeting to ask for a promotion or to gain the support of someone in a position of authority. The Sun rules leadership, recognition and your vitality. You can also use his hour to spend time in nature, meditate and reconnect with Source.",
      "ritual": "Work with the Sun to build your self-confidence, strengthen your self-esteem and bring attention to your talents and accomplishments. If you’d love to be recognized for what you do, this is a wonderful hour to work with Sol.\n\nLight a yellow or white candle and place sunflowers or honey on your altar. Ask for recognition, an increase in vitality or the rejuvenation of your spirit."
    },
    "Moon": {
      "daytime": {
        "preview": "Set your intentions for the day, week or month ahead.",
        "schedule": "Set your intentions for the day, week or month ahead. The Moon rules your intuition, emotions and subconscious mind.",
        "ritual": "Place the High Priestess tarot card on your altar alongside a white candle and an offering of fresh water or Moon water."
      },
      "preview": "Set your intentions, tend to your home or ask for guidance through your dreams.",
      "schedule": "Set your intentions for the day, week or month ahead. The Moon rules your intuition, emotions and subconscious mind. Set aside time for meditation, dream work or tending to your home.\n\nOn Monday morning, use the Moon’s hour to set your intentions for the week, taking into consideration the zodiac sign she’s in.",
      "ritual": "Work with Luna to develop your intuition and psychic abilities, experience lucid or prophetic dreams and strengthen your connection to your higher self. Her hour is also associated with protection and glamour magick, influencing how you’re perceived by others.\n\nPlace the High Priestess tarot card on your altar alongside a white candle and an offering of fresh water or Moon water. Ask Luna for guidance through your dreams."
    },
    "Mars": {
      "preview": "Schedule a workout, get a project moving again or advocate for a cause you’re passionate about.",
      "schedule": "Schedule a workout, participate in a sport or enter a competition. Mars rules courage, desire and determination. Use his hour to take action on an intention you’ve set or get a project moving again that’s come to a standstill.\n\nThis is also a good hour to advocate for a cause you’re passionate about.",
      "ritual": "Work with Mars for courage, protection, physical strength and the determination to see something through to completion. His hour is also associated with sexual energy, passion and banishing magick.\n\nLight a red candle and make an offering of fresh water or red wine. Ask for the courage to pursue what you desire and the strength to overcome obstacles.\n\nFor a ritual to increase passion, choose a Mars hour on Friday, the day ruled by Venus."
    },
    "Mercury": {
      "preview": "Set aside time to write, have an important conversation or negotiate a sale.",
      "schedule": "Make an important phone call, send an email, schedule a meeting or give a presentation. Mercury rules communication, writing, learning and commerce. Use his hour to negotiate a sale, make travel arrangements, network or work on your marketing and advertising.\n\nIf you’re looking for work, schedule time for your job search during Mercury’s hour.",
      "ritual": "Work with Mercury to open the lines of communication, improve your concentration and develop your writing and public speaking abilities. You can also ask for assistance in finding employment, making a sale or attracting quick cash.\n\nPlace the Magician tarot card on your altar and offer Mercury a cup of sweetened coffee. Ask for the clarity and eloquence to express yourself and find just the right words to get your point across."
    },
    "Jupiter": {
      "preview": "Explore a business opportunity, further your education or deepen your spiritual practice.",
      "schedule": "Schedule a meeting to discuss a business opportunity, pursue a profitable venture or seek advice about a legal matter. Jupiter rules higher education, philosophy and spiritual growth. Use his hour to further your education, explore a subject you’re curious about or deepen your spiritual practice.",
      "ritual": "Jupiter is the Greater Benefic, associated with abundance, prosperity, good fortune and expansion. If you’ve already been working with an intention, you can use Jupiter’s hour to expand upon what you’ve been manifesting.\n\nPlace the Wheel of Fortune tarot card on your altar and make an offering of fresh fruit, an apple or a pomegranate. Ask for an increase in income, advancement in your career, material or spiritual blessings, or a fair outcome in a legal or contractual matter."
    },
    "Venus": {
      "preview": "Make time for romance, enjoy the arts or set an intention for what you’d love to attract into your life.",
      "schedule": "Plan a date, spend time with friends, book a beauty appointment or enjoy the arts. Venus rules love, beauty, attraction, money and our capacity for enjoyment. If you’re an artist, writer or musician, set aside time during her hour to create.",
      "ritual": "Work with Venus to attract what you desire. This can include love, friendship, financial abundance, creative inspiration and the material things you’d love to have. You can also work with her to strengthen an existing relationship or encourage reconciliation.\n\nMake an offering of roses, chocolates or honey. Venus’s hour is also a lovely time for a sweetening bath. Prepare your bath on Friday and take it during an hour of Venus, focusing on what you’d like to attract into your life."
    },
    "Saturn": {
      "preview": "Set aside uninterrupted time to study, organize your finances or finish something you’ve started.",
      "schedule": "Set aside uninterrupted time to study, meditate, organize your finances or finish something you’ve started. Saturn rules time, discipline, structure and responsibility. Use his hour for long-term financial planning, professional development, career planning and setting goals.\n\nHis hour is particularly suited to work that requires patience, concentration and sustained effort.",
      "ritual": "Work with Saturn for stability, discipline, perseverance and protection. Saturn rules binding magick, which can include binding yourself to a commitment or a promise you’ve made. You can also work with him to put an end to gossip or to assist you in working through grief and endings.\n\nPlace the World tarot card on your altar and offer Saturn a cup of unsweetened coffee. Ask for the patience and discipline to honor your commitments and bring your work to completion."
    }
  }
} satisfies {
  introduction: string;
  scheduleTitle: string;
  ritualTitle: string;
  timingTitle: string;
  rulers: Record<HourRuler, { preview: string; schedule: string; ritual: string; daytime?: { preview: string; schedule: string; ritual: string } }>;
};

export type HourContactReading = {
  other: HourRuler;
  aspect: "trine" | "sextile" | "square" | "opposition";
  signs?: Partial<Record<HourRuler, string>>;
  heading: string;
  body: string;
};

export const planetaryHourContacts: Record<HourRuler, HourContactReading[]> = {
  "Sun": [
    {
      "other": "Jupiter",
      "aspect": "trine",
      "heading": "🟢 Harmonious · Sun trine Jupiter",
      "body": "The Sun is forming a harmonious trine with Jupiter, the Greater Benefic and planet of abundance, opportunity and good fortune. If you’d like to be considered for a promotion, advance in your career or gain the support of someone in a position of authority, this is a favorable hour to make your request.\n\nSchedule a meeting, seek recognition for your accomplishments or pursue an opportunity for professional advancement.\n\nThis is also a particularly favorable hour for rituals dedicated to Sol, as well as manifestation work involving success, recognition, leadership, self-confidence and personal power."
    },
    {
      "other": "Moon",
      "aspect": "square",
      "heading": "🟠 Challenging · Moon square Sun",
      "body": "The Moon is approaching a square with the Sun. If you’re planning to ask for a promotion, seek the approval of someone in a position of authority or initiate something for which you’d like to receive recognition, I’d recommend choosing another Sun hour.\n\nYou can still spend time outdoors, meditate, tend to your spiritual practice or take some time for yourself to rest and rejuvenate.\n\nI’d postpone any rituals dedicated to Sol, as well as any magick involving recognition, success, vitality, self-confidence or professional advancement, until the Moon has moved away from her square with the Sun."
    }
  ],
  "Moon": [
    {
      "other": "Jupiter",
      "aspect": "sextile",
      "heading": "🟢 Harmonious · Moon sextile Jupiter",
      "body": "The Moon is forming a harmonious sextile with Jupiter. Jupiter expands upon what he comes into contact with, making this a particularly lovely hour to set intentions for something you’d like to see grow.\n\nIf you’ve already set your intentions for the week or month ahead, use this hour to expand upon what you’ve been calling into your life. You can also spend time meditating, developing your intuition or deepening your spiritual practice.\n\nThis is a favorable hour for rituals dedicated to Luna, manifestation work involving abundance and spiritual growth, and magick associated with intuition, prophetic dreams and psychic development."
    },
    {
      "other": "Mars",
      "aspect": "square",
      "heading": "🟠 Challenging · Moon square Mars",
      "body": "The Moon is approaching a square with Mars. If you’re planning to set new intentions, initiate a project or begin a new manifestation cycle, I’d recommend waiting for a more favorable Moon hour.\n\nUse this time to tend to your home, clear out physical clutter or continue your regular meditation practice. You can also revisit the intentions you’ve already set.\n\nI’d postpone any rituals dedicated to Luna, as well as any magick involving manifestation, intuition, psychic development, dream work or glamour, until the Moon has moved away from her square with Mars."
    }
  ],
  "Mars": [
    {
      "other": "Jupiter",
      "aspect": "sextile",
      "heading": "🟢 Harmonious · Mars sextile Jupiter",
      "body": "Mars is forming a harmonious sextile with Jupiter. Mars gives you the courage and determination to pursue what you desire, while Jupiter brings opportunities for growth and advancement.\n\nIf you’ve been waiting for a favorable time to take action on an intention you’ve set, pursue an opportunity or get a stagnant project moving again, this is the Mars hour I’d choose.\n\nSchedule a workout, participate in a competition or advocate for a cause you’re passionate about.\n\nThis is also a favorable hour for rituals dedicated to Mars, as well as any magick involving courage, strength, protection, determination, personal advancement and overcoming obstacles."
    },
    {
      "other": "Moon",
      "aspect": "opposition",
      "heading": "🟠 Challenging · Moon opposite Mars",
      "body": "The Moon is approaching an opposition to Mars. If you’re choosing a time to initiate an important undertaking, enter a competition or take action on something you’ve been wanting to pursue, I’d recommend waiting for a more favorable Mars hour.\n\nYou can still go to the gym, attend your regularly scheduled practice or continue working on a project you’ve already started.\n\nI’d postpone any rituals dedicated to Mars, as well as any magick involving strength, aggression, courage, protection or personal advancement, until the Moon has moved away from her opposition to Mars."
    }
  ],
  "Mercury": [
    {
      "other": "Venus",
      "aspect": "sextile",
      "heading": "🟢 Harmonious · Mercury sextile Venus",
      "body": "Mercury is forming a harmonious sextile with Venus. Mercury rules communication, commerce and negotiation, while Venus rules attraction, relationships, harmony and the flow of money.\n\nIf you’d like to reconnect with someone, extend an invitation, negotiate a sale or establish a new business relationship, this is a favorable hour to reach out. Schedule an important meeting, send an email or introduce your work to potential clients.\n\nThis is also a lovely hour for rituals dedicated to Mercury, particularly if you’d like to open the lines of communication, attract business, find employment or reestablish communication with someone you’ve lost touch with."
    },
    {
      "other": "Mars",
      "aspect": "opposition",
      "heading": "🟠 Challenging · Mercury opposite Mars",
      "body": "Mercury is approaching an opposition to Mars. If you have an important conversation to initiate, an agreement to sign or a business negotiation to enter into, I’d recommend choosing another Mercury hour.\n\nYou can use this time to write, study, review correspondence or prepare for an upcoming presentation. If you’re writing an important email, you can compose it now and schedule it to be sent during a more favorable Mercury hour.\n\nI’d postpone any rituals dedicated to Mercury, as well as any magick involving communication, negotiations, employment, business transactions or opening the lines of communication, until Mercury has moved away from his opposition to Mars."
    }
  ],
  "Jupiter": [
    {
      "other": "Moon",
      "aspect": "sextile",
      "signs": {
        "Moon": "Taurus",
        "Jupiter": "Cancer"
      },
      "heading": "🟢 Harmonious · Moon sextile Jupiter",
      "body": "The Moon in Taurus is forming a harmonious sextile with Jupiter in Cancer. The Moon is exalted in Taurus, and Jupiter is exalted in Cancer, making this a particularly favorable combination for manifestation and abundance work.\n\nIf you’re considering pursuing a business opportunity, furthering your education or seeking professional advancement, this is a favorable hour to initiate those activities. Schedule a meeting, submit an application or seek the assistance of someone who can help further your endeavors.\n\nThis is also a wonderful hour for rituals dedicated to Jupiter, as well as any magick involving prosperity, good fortune, financial growth, career advancement, justice and material or spiritual blessings."
    },
    {
      "other": "Mars",
      "aspect": "opposition",
      "heading": "🟠 Challenging · Jupiter opposite Mars",
      "body": "Jupiter is approaching an opposition to Mars. If you’re choosing a time to initiate a business venture, enter into a financial agreement or pursue an opportunity for expansion, I’d recommend waiting for a more favorable Jupiter hour.\n\nYou can still explore your options, research a business opportunity, further your studies or continue your spiritual practice.\n\nI’d postpone any rituals dedicated to Jupiter, as well as any magick involving prosperity, financial abundance, good fortune, career advancement or favorable outcomes in legal matters, until Jupiter has moved away from his opposition to Mars.\n\nI’d also wait to create or consecrate a Jupiter talisman."
    }
  ],
  "Venus": [
    {
      "other": "Jupiter",
      "aspect": "sextile",
      "heading": "🟢 Harmonious · Venus sextile Jupiter",
      "body": "Venus is forming a harmonious sextile with Jupiter, bringing together the two benefics. Venus gives us the ability to attract what we desire, while Jupiter expands upon what we attract.\n\nIf you’d like to ask someone out, make a new connection, reconcile with someone or pursue a creative or financial opportunity, this is a particularly lovely Venus hour to do so.\n\nSchedule a beauty appointment, enjoy the arts, spend time with someone you love or devote some time to your own creative endeavors.\n\nThis is also a favorable hour for rituals dedicated to Venus, sweetening baths and any magick involving attraction, love, friendship, reconciliation, beauty, creative inspiration, financial abundance and business success."
    },
    {
      "other": "Mars",
      "aspect": "square",
      "heading": "🟠 Challenging · Venus square Mars",
      "body": "Venus is approaching a square with Mars. If you’re choosing a time to initiate a romantic relationship, ask someone out, reconcile with someone or enter into a new business partnership, I’d recommend waiting for a more favorable Venus hour.\n\nYou can still enjoy your regularly scheduled beauty appointment, spend time with friends, listen to music or work on something creative.\n\nI’d postpone any rituals dedicated to Venus, as well as any magick involving attraction, love, reconciliation, harmony, beauty, financial abundance or strengthening a relationship, until Venus has moved away from her square with Mars.\n\nIf you’ve already prepared your sweetening bath, you can save it for a more favorable Venus hour."
    }
  ],
  "Saturn": [
    {
      "other": "Moon",
      "aspect": "trine",
      "heading": "🟢 Harmonious · Moon trine Saturn",
      "body": "The Moon is forming a harmonious trine with Saturn. Saturn rules time, discipline, perseverance and our ability to make and honor commitments.\n\nIf you’d like to establish a regular meditation practice, commit to a course of study or begin working toward a long-term goal, this is a favorable hour to get started. You can also schedule time for financial planning, professional development and organizing your long-term responsibilities.\n\nSaturn binds things, including promises, commitments and contracts. If you’ve made a promise to yourself that you’d like assistance in keeping, this is a favorable hour to work with Saturn.\n\nYou can also schedule rituals involving stability, protection, discipline, perseverance and binding magick."
    },
    {
      "other": "Moon",
      "aspect": "square",
      "heading": "🟠 Challenging · Moon square Saturn",
      "body": "The Moon is approaching a square with Saturn. If you’re choosing a time to enter into a long-term agreement, make a new commitment, sign a lease or take on additional responsibilities, I’d recommend waiting for a more favorable Saturn hour.\n\nUse this time to organize your finances, study, finish outstanding work or attend to responsibilities you’ve already taken on.\n\nI’d postpone any rituals dedicated to Saturn, as well as any magick involving stability, discipline, protection, binding or committing yourself to a long-term endeavor, until the Moon has moved away from her square with Saturn."
    }
  ]
};
