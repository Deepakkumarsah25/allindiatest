(function () {
  const DICT = {
    // Header & Navigation
    "Home": "होम",
    "Shorts MCQ": "शॉर्ट्स MCQ",
    "Follower": "फ़ॉलोअर",
    "Library": "लाइब्रेरी",
    "History": "हिस्ट्री",
    "Create Test": "टेस्ट बनाएँ",
    "Search": "खोजें",
    "Settings": "सेटिंग्स",
    "Your Channel": "आपका चैनल",
    "Sign out": "साइन आउट",
    "Theme": "थीम",
    "Help": "सहायता",
    "Send feedback": "फ़ीडबैक भेजें",
    "You": "आप",

    // Home & Chips
    "All Exams": "सभी परीक्षाएँ",
    "SSC Exams": "SSC परीक्षाएँ",
    "Banking Exams": "बैंकिंग परीक्षाएँ",
    "Railway Exams": "रेलवे परीक्षाएँ",
    "UPSC / Civil Services": "UPSC / सिविल सेवा",
    "NEET Exam": "NEET परीक्षा",
    "JEE Exam": "JEE परीक्षा",
    "State Government Exams": "राज्य सरकार परीक्षाएँ",
    "Police / Defence Exams": "पुलिस / रक्षा परीक्षाएँ",
    "Teaching Exams (CTET / TET)": "शिक्षक परीक्षाएँ (CTET / TET)",
    "Computer / IT Tests": "कंप्यूटर / IT टेस्ट",
    "Mock Tests": "मॉक टेस्ट",
    "Previous Year Papers": "पिछले वर्ष के प्रश्नपत्र",
    "Class 10 Exams": "कक्षा 10 परीक्षाएँ",
    "Class 12 Exams": "कक्षा 12 परीक्षाएँ",
    "Entrance Exams": "प्रवेश परीक्षाएँ",
    "Competitive Exams": "प्रतियोगी परीक्षाएँ",
    "Follow": "फ़ॉलो करें",
    "Following": "फ़ॉलो कर रहे हैं",
    "No tests available": "कोई टेस्ट उपलब्ध नहीं है",
    "Start Test": "टेस्ट शुरू करें",
    "Start Now": "अभी शुरू करें",
    "Cancel": "रद्द करें",

    // Channel / History / Profile
    "All": "सभी",
    "Live": "लाइव",
    "Draft": "ड्राफ्ट",
    "Publish (Public)": "पब्लिश (पब्लिक)",
    "Test Link": "टेस्ट लिंक",
    "Delete": "हटाएँ",
    "Clear all history": "सारी हिस्ट्री साफ़ करें",
    "Pause history": "हिस्ट्री रोकें",
    "No history found": "कोई हिस्ट्री नहीं मिली",
    "Today": "आज",
    "Yesterday": "कल",
    "This week": "इस सप्ताह",
    "Older": "पुराना",

    // Create Test & Publish Pages
    "Create Test Questions": "टेस्ट प्रश्न बनाएँ",
    "Added Questions": "जोड़े गए प्रश्न",
    "Save All": "सभी सेव करें",
    "Create Question with AI": "AI से प्रश्न बनाएँ",
    "Generate from Topic": "टॉपिक से बनाएँ",
    "Scan PDF & Generate": "PDF स्कैन करके बनाएँ",
    "Topic / Subject / Prompt": "टॉपिक / विषय / प्रॉम्प्ट",
    "Focus Topic inside PDF (Optional)": "PDF में मुख्य टॉपिक (वैकल्पिक)",
    "Questions": "प्रश्न संख्या",
    "Type": "प्रकार",
    "Language": "भाषा",
    "Marks / Q": "अंक / प्रश्न",
    "Generate Questions": "प्रश्न जनरेट करें",
    "Back": "वापस",
    "Confirm & Add All to Test": "कन्फ़र्म करें और टेस्ट में जोड़ें",
    "Add New Question": "नया प्रश्न जोड़ें",
    "Question Type": "प्रश्न का प्रकार",
    "Marks": "अंक",
    "Write Your Question": "अपना प्रश्न लिखें",
    "Options (MCQ)": "विकल्प (MCQ)",
    "+ Add More Options": "+ और विकल्प जोड़ें",
    "Auto Translate": "ऑटो ट्रांसलेट",
    "Add Question to Test": "टेस्ट में प्रश्न जोड़ें",
    "Update Question": "प्रश्न अपडेट करें",
    "Cancel Edit": "संपादन रद्द करें",
    "Publish Assessment": "टेस्ट पब्लिश करें",
    "Test Details": "टेस्ट विवरण",
    "Test Name": "टेस्ट का नाम",
    "Duration (Minutes)": "अवधि (मिनट)",
    "Description": "विवरण",
    "Cover Thumbnail": "कवर थंबनेल",
    "Upload Image": "इमेज अपलोड करें",
    "Change Image": "इमेज बदलें",

    // Settings Sidebar & Main Sections
    "Account": "खाता (Account)",
    "Notification": "नोटिफ़िकेशन",
    "Privacy": "प्राइवेसी",
    "Billing": "बिलिंग",
    "Monetization": "मॉनेटाइज़ेशन",
    "Advanced": "एडवांस",

    // Account Section
    "Google Account": "गूगल अकाउंट",
    "Manage your email and personal data": "अपना ईमेल और व्यक्तिगत डेटा प्रबंधित करें",
    "Channel customization": "चैनल कस्टमाइज़ेशन",
    "Change channel art and branding": "चैनल का नाम, आर्ट और ब्रांडिंग बदलें",
    "Edit channel": "चैनल संपादित करें",
    "Email preferences": "ईमेल प्राथमिकताएँ",
    "Receive updates and promotions": "वेबसाइट के नए फीचर और अपडेट ईमेल पर प्राप्त करें",
    "Language & Region": "भाषा और क्षेत्र",
    "Set preferred language": "अपनी पसंदीदा भाषा चुनें",
    "Manage your account": "अपना खाता प्रबंधित करें",
    "Update account security, personal info & privacy preferences": "अकाउंट सुरक्षा, ईमेल और व्यक्तिगत जानकारी अपडेट करें",
    "Privacy dashboard": "प्राइवेसी डैशबोर्ड",
    "Manage your data controls": "अपने डेटा और प्राइवेसी नियंत्रण प्रबंधित करें",
    "Go to dashboard": "डैशबोर्ड खोलें",
    "Not logged in": "लॉगिन नहीं है",

    // Other Settings Sections
    "Push notifications": "पुश नोटिफ़िकेशन",
    "Receive alerts on mobile and desktop": "मोबाइल और डेस्कटॉप पर अलर्ट प्राप्त करें",
    "Email notifications": "ईमेल नोटिफ़िकेशन",
    "Get updates about new videos and replies": "नए अपडेट और जवाब ईमेल से पाएं",
    "Subscriptions": "सब्सक्रिप्शन",
    "Notify me when channels I follow upload": "फ़ॉलो किए गए चैनल के नए टेस्ट पर सूचना पाएं",
    "Comments & replies": "कमेंट्स और रिप्लाई",
    "Alerts when someone replies to your comment": "रिप्लाई आने पर सूचना पाएं",
    "Recommended content": "सुझाई गई सामग्री",
    "Notify me about trending videos": "ट्रेंडिंग टेस्ट के बारे में सूचना पाएं",
    "Keep all saved playlists private": "सेव की गई लिस्ट प्राइवेट रखें",
    "Others cannot view your playlists": "अन्य लोग आपकी लिस्ट नहीं देख पाएंगे",
    "Pause watch history": "वॉच हिस्ट्री रोकें",
    "Prevent future searches from saving": "आगे की हिस्ट्री सेव होने से रोकें",
    "Incognito mode by default": "डिफ़ॉल्ट इनकॉग्निटो मोड",
    "Browse without saving activity": "गतिविधि सेव किए बिना ब्राउज़ करें",
    "Keep my subscriptions private": "मेरी सब्सक्रिप्शन प्राइवेट रखें",
    "Control who sees channels you follow": "नियंत्रित करें कि कौन आपके फ़ॉलो किए चैनल देखे",
    "Clear watch history": "वॉच हिस्ट्री साफ़ करें",
    "Remove all previously watched videos": "पहले देखे गए सभी टेस्ट हटाएँ",
    "Clear history": "हिस्ट्री साफ़ करें",
    "Billing & Subscriptions": "बिलिंग और सब्सक्रिप्शन",
    "Monetization Status": "मॉनेटाइज़ेशन स्थिति",
    "Apply For Monetization": "मॉनेटाइज़ेशन के लिए आवेदन करें",
    "Apply Now": "अभी आवेदन करें",
    "Payment account": "भुगतान खाता",
    "AdSense link for revenue payouts": "राजस्व भुगतान के लिए AdSense लिंक",
    "Link AdSense account": "AdSense खाता लिंक करें",
    "Estimated earnings": "अनुमानित कमाई",
    "Current balance (Demo)": "वर्तमान बैलेंस",
    "Minimum payout threshold": "न्यूनतम भुगतान सीमा",
    "Payouts enabled once balance reaches ₹100": "₹100 होने पर भुगतान सक्रिय होगा",
    "Withdraw earnings": "कमाई निकालें",
    "Developer options": "डेवलपर विकल्प",
    "Enable experimental labs features": "प्रयोगात्मक सुविधाएँ सक्षम करें",
    "Debug logging": "डीबग लॉगिंग",
    "Save diagnostic data for troubleshooting": "समस्या निवारण के लिए लॉग सेव करें",
    "Video codec preference": "कोडेक प्राथमिकता",
    "Use AV1 / VP9 when available": "उपलब्ध होने पर AV1 / VP9 उपयोग करें",
    "Reset all settings": "सभी सेटिंग्स रीसेट करें",
    "Restore factory defaults": "डिफ़ॉल्ट सेटिंग्स पुनर्स्थापित करें",
    "Reset now": "अभी रीसेट करें",

    // Sub-pages (Channel Customization, Manage Account, Privacy Dashboard)
    "Channel Customization": "चैनल कस्टमाइज़ेशन",
    "Channel Name": "चैनल का नाम",
    "Channel Bio / Description": "चैनल बायो / विवरण",
    "Save Changes": "परिवर्तन सेव करें",
    "Back to Settings": "सेटिंग्स पर वापस जाएँ",
    "Manage Your Account": "अपना खाता प्रबंधित करें",
    "Current Email Address": "वर्तमान ईमेल पता",
    "New Email Address": "नया ईमेल पता",
    "Update Email": "ईमेल अपडेट करें",
    "Account Information": "खाता जानकारी",
    "Role": "भूमिका",
    "Privacy Dashboard": "प्राइवेसी डैशबोर्ड",
    "Privacy Controls": "प्राइवेसी नियंत्रण",
    "Show Profile Publicly": "प्रोफ़ाइल पब्लिक दिखाएँ",
    "Allow students and visitors to open your public teacher profile": "छात्रों और विज़िटर्स को आपकी पब्लिक प्रोफ़ाइल देखने दें",
    "Save View History": "व्यू हिस्ट्री सेव करें",
    "Record tests you open in your History page": "खोले गए टेस्ट आपकी हिस्ट्री में सेव करें",
    "Pause History": "हिस्ट्री रोकें",
    "Temporarily pause adding new items to your history": "हिस्ट्री में नए आइटम जुड़ना अस्थायी रूप से रोकें",
    "Your Data & Activity": "आपका डेटा और गतिविधि",
    "Viewed Tests": "देखे गए टेस्ट",
    "Tests Created": "बनाए गए टेस्ट",
    "Followers": "फ़ॉलोअर्स",
    "Export My Data (JSON)": "मेरा डेटा डाउनलोड करें (JSON)",
    "Clear View History": "व्यू हिस्ट्री साफ़ करें"
  };

  const originalTextMap = new WeakMap();
  const originalAttrMap = new WeakMap();
  let isApplying = false;

  function normalizeText(str) {
    return String(str || "").replace(/\s+/g, " ").trim();
  }

  function translateTextNodes(root, lang) {
    if (!root) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    let node;
    while ((node = walker.nextNode())) {
      const parent = node.parentElement;
      if (!parent) continue;
      const tag = parent.tagName;
      if (tag === "SCRIPT" || tag === "STYLE" || tag === "NOSCRIPT" || tag === "TEXTAREA") continue;
      if (parent.closest("[data-no-i18n]")) continue;

      if (!originalTextMap.has(node)) {
        originalTextMap.set(node, node.nodeValue);
      }
      const orig = originalTextMap.get(node);
      if (lang === "Hindi") {
        const trimmed = normalizeText(orig);
        if (trimmed && DICT[trimmed]) {
          const leading = orig.match(/^\s*/)?.[0] || "";
          const trailing = orig.match(/\s*$/)?.[0] || "";
          node.nodeValue = leading + DICT[trimmed] + trailing;
        }
      } else {
        node.nodeValue = orig;
      }
    }

    root.querySelectorAll("input[placeholder], textarea[placeholder]").forEach((el) => {
      if (!originalAttrMap.has(el)) {
        originalAttrMap.set(el, { placeholder: el.getAttribute("placeholder") || "" });
      }
      const saved = originalAttrMap.get(el);
      if (lang === "Hindi" && saved.placeholder && DICT[saved.placeholder]) {
        el.setAttribute("placeholder", DICT[saved.placeholder]);
      } else {
        el.setAttribute("placeholder", saved.placeholder);
      }
    });
  }

  function applySiteLanguage(lang) {
    const targetLang = lang === "Hindi" ? "Hindi" : "English";
    isApplying = true;
    try {
      document.documentElement.lang = targetLang === "Hindi" ? "hi" : "en";
      translateTextNodes(document.body, targetLang);
    } finally {
      isApplying = false;
    }
  }

  function setSiteLanguage(lang) {
    const targetLang = lang === "Hindi" ? "Hindi" : "English";
    try {
      localStorage.setItem("ridtech_lang", targetLang);
    } catch (_) {}
    applySiteLanguage(targetLang);
  }

  function initSiteLanguage() {
    let saved = "English";
    try {
      saved = localStorage.getItem("ridtech_lang") || "English";
    } catch (_) {}
    if (saved === "Hindi") {
      applySiteLanguage("Hindi");
    }

    const observer = new MutationObserver(() => {
      if (isApplying) return;
      let current = "English";
      try {
        current = localStorage.getItem("ridtech_lang") || "English";
      } catch (_) {}
      if (current === "Hindi") {
        applySiteLanguage("Hindi");
      }
    });

    if (document.body) {
      observer.observe(document.body, { childList: true, subtree: true });
    }
  }

  window.applySiteLanguage = applySiteLanguage;
  window.setSiteLanguage = setSiteLanguage;

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initSiteLanguage);
  } else {
    initSiteLanguage();
  }
})();
