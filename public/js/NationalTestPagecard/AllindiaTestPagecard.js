
const questions = window.questions || [];

let currentQuestion = 0;
let language = "en";
let timeLeft = (parseInt(window.testDuration, 10) || 60) * 60;

let timerInterval;
let quizStartTime = Date.now(); // ✅ ADD THIS


// ----------------- Load Question -----------------


function loadQuestion(index) {

    const q = questions[index];

    if (!q) return;

    q.visited = true;

    // ✅ Question Text Support
    const questionText =
        q.question_en ||
        q.question_hi ||
        q.text ||
        "";

    // ✅ Options Support
    const options =
        q.options_en ||
        q.options_hi ||
        q.options ||
        [];

    // Question text
    document.getElementById("question").textContent =
        `Q${index + 1}. ${questionText}`;

    // Question counter
    document.getElementById("questionCounter").textContent =
        `Question ${index + 1} of ${questions.length}`;

    // Marks
    document.getElementById("questionMarks").textContent =
        "Marks: " + (q.points || 1);

    // Options
    const optionsElement =
        document.getElementById("options");

    optionsElement.innerHTML = "";

    options.forEach((opt, i) => {

        const optionText =
            typeof opt === "string"
                ? opt
                : (opt.text || "");
        const optionValue =
            typeof opt === "string"
                ? opt
                : opt.text;

        const isSelected =
            q.selected === i;

        const div =
            document.createElement("div");

        div.className = "option-box";

        div.style = `
            border: 2px solid ${isSelected ? "#007bff" : "#ccc"};
            background-color: ${isSelected ? "#e7f1ff" : "white"};
            padding: 10px;
            border-radius: 8px;
            margin: 6px 0;
            cursor: pointer;
        `;

        div.innerHTML = `
            <input
                type="radio"
                name="option"
                value="${i}"
                ${isSelected ? "checked" : ""}
                style="margin-right:8px;"
            >

            ${optionText}
        `;

        div.addEventListener("click", () => {

            markAttempted(index, i);

            loadQuestion(index);

        });

        optionsElement.appendChild(div);

    });


  const nextBtn = document.getElementById("nextBtn");
  if (nextBtn) {
    if (index >= questions.length - 1) {
      nextBtn.style.display = "none";
    } else {
      nextBtn.style.display = "";
      nextBtn.textContent = "Next";
      nextBtn.onclick = nextQuestion;
    }
  }

  const prevBtn = document.getElementById("prevBtn");
  if (prevBtn) {
    prevBtn.disabled = index <= 0;
  }

  const markBtn = document.getElementById("markBtn");
  if (markBtn) {
    markBtn.textContent = q.marked ? "Marked ✓" : "Mark";
    markBtn.classList.toggle("is-marked", Boolean(q.marked));
  }

    updateNavigation();
}

// ----------------- Attempt Mark -----------------
function markAttempted(index, selectedOptionIndex) {
    questions[index].attempted = true;
    questions[index].selected = selectedOptionIndex;
}

function toggleMarkQuestion() {
    if (!questions[currentQuestion]) return;
    questions[currentQuestion].marked = !questions[currentQuestion].marked;
    loadQuestion(currentQuestion);
}

function markQuestion() {
    questions[currentQuestion].marked = true;
    loadQuestion(currentQuestion);
}

// ----------------- Next / Previous -----------------

function nextQuestion() {
    if (currentQuestion < questions.length - 1) {
        currentQuestion++;
        loadQuestion(currentQuestion);
    }
}

function prevQuestion() {
    if (currentQuestion > 0) {
        currentQuestion--;
        loadQuestion(currentQuestion);
    }
}

function changeLanguage() {
    language = document.getElementById("languageSelect")?.value || "en";
    loadQuestion(currentQuestion);
}

// ----------------- Final Submit -----------------
function submitQuiz() {

    // ===============================
    // CALCULATE REAL TIME TAKEN
    // ===============================
    const startTime =
        Number(localStorage.getItem("quizStartTime"));

    let timeTaken = "0 sec";

    if (startTime) {

        const endTime = Date.now();

        const diffSeconds =
            Math.floor((endTime - startTime) / 1000);

        timeTaken = diffSeconds + " sec";

        localStorage.setItem(
            "timeTaken",
            timeTaken
        );
    }

    // ===============================
    // IDS
    // ===============================
    const testId =
        document.getElementById("testId")?.value || "";

    const studentId =
        document.getElementById("studentId")?.value || "";
    const sendSessionId =
        document.getElementById("sendSessionId")?.value || "";
    let attempted = 0;
    let notAttempted = 0;
    let score = 0;

    // ===============================
    // SCORE + ANSWER SAVE
    // ===============================
    questions.forEach(q => {

        // ✅ SUPPORT ALL FORMATS
        const options =
            q.options ||
            q.options_en ||
            q.options_hi ||
            [];

        // ✅ FIND CORRECT ANSWER
        const correctOption =
            options.find(opt => opt.isCorrect);

        q.correctAnswer =
            typeof correctOption === "string"
                ? correctOption
                : (correctOption?.text || "");

        // ===========================
        // ATTEMPTED
        // ===========================
        if (q.attempted) {

            attempted++;

            const selectedOption =
                options[q.selected];

            // ✅ SAVE SELECTED ANSWER
            q.selectedAnswer =
                typeof selectedOption === "string"
                    ? selectedOption
                    : (selectedOption?.text || "");

            // ✅ CHECK CORRECT
            if (
                selectedOption &&
                selectedOption.isCorrect
            ) {

                score += (q.points || 1);

            }

        }

        // ===========================
        // NOT ATTEMPTED
        // ===========================
        else {

            notAttempted++;

            q.selectedAnswer =
                "Not Attempted";

        }

    });

    // ===============================
    // SAVE DATA
    // ===============================
    localStorage.setItem(
        "attempted",
        attempted
    );

    localStorage.setItem(
        "notAttempted",
        notAttempted
    );

    localStorage.setItem(
        "score",
        score
    );

    localStorage.setItem(
        "questions",
        JSON.stringify(questions)
    );

    localStorage.setItem(
        "timeTaken",
        timeTaken
    );

    console.log(
        "MODE:",
        studentId ? "STUDENT" : "TEACHER"
    );

    console.log({
        testId,
        studentId,
        score,
        attempted,
        notAttempted
    });

    // ===============================
    // DRAFT STUDENT MODE (NO DIRECT RESULT SHOWN TO STUDENT)
    // ===============================
    if (window.isDraftStudentMode) {
        if (!isSubmitted && !localStorage.getItem("quizSubmitted")) {
            const ok = confirm("Are you sure you want to submit the test? Your answers will be sent directly to your teacher.");
            if (!ok) return;
        }
        isSubmitted = true;
        localStorage.setItem("quizSubmitted", "true");
        if (timerInterval) clearInterval(timerInterval);

        try {
            localStorage.removeItem("questions");
            localStorage.removeItem("score");
            localStorage.removeItem("attempted");
            localStorage.removeItem("notAttempted");
            localStorage.removeItem("previewMode");
        } catch (_) {}

        const payloadAnswers = questions.map((q, idx) => ({
            questionIndex: idx,
            selectedIndex: (q.attempted && q.selected !== undefined && q.selected !== null) ? Number(q.selected) : null
        }));

        document.querySelectorAll(".submit-btn").forEach((b) => {
            b.disabled = true;
            b.textContent = "Submitting...";
        });

        fetch("/National-Test-Series/draft-test/submit", {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                testId,
                timeTaken,
                sno: window.draftSno || null,
                answers: payloadAnswers
            })
        })
            .then((res) => res.json())
            .then((data) => {
                if (!data || !data.success) {
                    throw new Error((data && data.msg) || "Submit failed");
                }
                window.location.href = data.redirectUrl || "/National-Test-Series/draft-submitted";
            })
            .catch((err) => {
                console.error("DRAFT SUBMIT ERROR:", err);
                isSubmitted = false;
                localStorage.removeItem("quizSubmitted");
                document.querySelectorAll(".submit-btn").forEach((b) => {
                    b.disabled = false;
                    b.textContent = "Submit Test";
                });
                alert(err.message || "Submission failed. Please try again.");
            });
        return;
    }

    // ===============================
    // TEACHER PREVIEW MODE
    // ===============================
    if (!studentId) {

        localStorage.setItem(
            "previewMode",
            "teacher"
        );

        window.location.href =
            "/testsubmitedbyteacher/advance-submit-test.html";

        return;
    }

    // ===============================
    // 👨‍🎓 STUDENT REAL SUBMISSION
    // ===============================
    const confirmation =
        confirm(
            "Are you sure you want to submit the test?"
        );

    if (!confirmation) return;
    console.log("SEND SESSION =", sendSessionId);
    fetch("/student/submit-test", {

        method: "POST",

        headers: {
            "Content-Type": "application/json"
        },

        body: JSON.stringify({
            studentId,
            testId,
            score,
            sendSessionId
        })

    })
        .then(res => res.text())

        .then(() => {

            window.location.href =
                "/TestSubmitedStudent/submit-student-test.html";

        })

        .catch(err => {

            console.error(
                "Submit Error:",
                err
            );

            alert("Submission failed. Please try again.");

        });
}
// ----------------- Navigation Circles -----------------
function updateNavigation() {
    const nav = document.getElementById("circleContainer");
    if (!nav) return;
    nav.innerHTML = "";

    let cAnswered = 0;
    let cNotAttempted = 0;
    let cMarked = 0;
    let cVisited = 0;

    questions.forEach((q, i) => {
        let className = "circle";

        if (q.marked) {
            className += " marked";
            cMarked += 1;
        } else if (q.attempted) {
            className += " answered";
            cAnswered += 1;
        } else if (q.visited) {
            className += " visited";
            cVisited += 1;
        } else {
            className += " not-attempted";
            cNotAttempted += 1;
        }

        if (i === currentQuestion) {
            className += " current-q";
        }

        nav.innerHTML += `
        <div class="${className}" onclick="jumpToQuestion(${i})">
            ${i + 1}
        </div>`;
    });

    const elA = document.getElementById("cntAnswered");
    const elN = document.getElementById("cntNotAttempted");
    const elM = document.getElementById("cntMarked");
    const elV = document.getElementById("cntVisited");
    if (elA) elA.textContent = String(cAnswered);
    if (elN) elN.textContent = String(cNotAttempted);
    if (elM) elM.textContent = String(cMarked);
    if (elV) elV.textContent = String(cVisited);
}

function jumpToQuestion(index) {
    currentQuestion = index;
    loadQuestion(index);
}

// ----------------- Timer -----------------
function startTimer() {

    const timerElement = document.getElementById("timer");

    // ✅ Old timer clear
    if (timerInterval) {
        clearInterval(timerInterval);
    }

    timerInterval = setInterval(() => {

        if (isNaN(timeLeft)) {
            console.error("⛔ timeLeft is NaN");
            clearInterval(timerInterval);
            return;
        }

        if (timeLeft <= 0) {
            clearInterval(timerInterval);
            submitQuiz();
            return;
        }

        const hours = String(Math.floor(timeLeft / 3600)).padStart(2, "0");
        const minutes = String(Math.floor((timeLeft % 3600) / 60)).padStart(2, "0");
        const seconds = String(timeLeft % 60).padStart(2, "0");

        timerElement.textContent =
            `Time Left: ${hours}:${minutes}:${seconds}`;

        timeLeft--;
    }, 1000);
}

// ----------------- Camera & Movement Detection -----------------
// let videoStream;
// let movementCount = 0;

// function startCamera() {
//     const container = document.createElement("div");
//     container.id = "camera-container";
//     container.style = `
//         position:fixed; top:10px; left:10px; width:130px; height:130px;
//         border-radius:50%; overflow:hidden; border:3px solid red; z-index:9999;
//     `;

//     document.body.appendChild(container);

//     const video = document.createElement("video");
//     video.autoplay = true;
//     video.playsinline = true;
//     video.style = "width:100%; height:100%; object-fit:cover;";
//     container.appendChild(video);

//     navigator.mediaDevices.getUserMedia({ video: true })
//         .then(stream => {
//             video.srcObject = stream;
//             videoStream = stream;
//             detectMovement(video);
//         })
//         .catch(() => alert("Camera access denied!"));
// }

// function detectMovement(video) {
//     const canvas = document.createElement("canvas");
//     const ctx = canvas.getContext("2d");
//     canvas.width = 160;
//     canvas.height = 160;

//     let lastData = null;

//     setInterval(() => {
//         ctx.drawImage(video, 0, 0, 160, 160);
//         const data = ctx.getImageData(0, 0, 160, 160);

//         if (lastData) {
//             let diff = 0;
//             for (let i = 0; i < data.data.length; i += 4) {
//                 diff += Math.abs(data.data[i] - lastData.data[i]);
//             }

//             if (diff > 1000000) {
//                 movementCount++;

//                 if (movementCount === 1) alert("⚠ Alert 1: No movement detected!");
//                 if (movementCount === 2) alert("⚠ Alert 2: Head not moving!");
//                 if (movementCount === 3) {
//                     alert("⚠ Alert 3: Restarting test...");
//                     restartTest();
//                 }
//             }
//         }
//         lastData = data;

//     }, 2000);
// }

// function restartTest() {
//     if (videoStream) videoStream.getTracks().forEach(t => t.stop());

//     const cam = document.getElementById("camera-container");
//     if (cam) cam.remove();

//     movementCount = 0;
//     currentQuestion = 0;
//     timeLeft = (parseInt(window.testDuration, 10) || 60) * 60;

//     questions.forEach(q => {
//         q.attempted = false;
//         q.selected = null;
//     });

//     // reset timer start
//     quizStartTime = Date.now();
//     localStorage.setItem("quizStartTime", quizStartTime);

//     loadQuestion(0);
//     startTimer();
//     startCamera();
// }


// ----------------- Page Load -----------------
// window.onload = function () {
//     if (questions.length === 0) {
//         alert("No Questions Loaded");
//         return;
//     }

//     // ✅ Save quiz start time
//     quizStartTime = Date.now();
//     localStorage.setItem("quizStartTime", quizStartTime);

//     loadQuestion(currentQuestion);
//     startTimer();
//     startCamera();
// };

// ----------------- Page Load -----------------
window.onload = function () {

    if (questions.length === 0) {
        alert("No Questions Loaded");
        return;
    }

    questions.forEach(q => {
        q.visited = false;
        q.marked = false;
    });

    // Reset previous submit guard and save quiz start time
    localStorage.removeItem("quizSubmitted");
    quizStartTime = Date.now();
    localStorage.setItem("quizStartTime", quizStartTime);

    loadQuestion(currentQuestion);
    startTimer();
};

// ----------------- Tab Change Detection (Draft Tests Only) -----------------

let tabChangeCount = 0;
let isSubmitted = false;
const isDraftExamGuardEnabled = Boolean(window.isDraftTest || window.isDraftStudentMode);

if (isDraftExamGuardEnabled) {
document.addEventListener("visibilitychange", function () {

    // Increment count only when tab becomes hidden
    if (document.hidden) {

        tabChangeCount++;

        // First Warning
        if (tabChangeCount === 1) {

            setTimeout(() => {
                alert(
                    "Proctoring Warning:\n\nSwitching tabs or leaving the test window is not permitted. On the next tab switch, your test will be submitted automatically."
                );
            }, 300);

        }

        // Second Time Submit
        else if (tabChangeCount >= 2) {

            setTimeout(() => {

                alert(
                    "Exam Integrity Notice:\n\nMultiple tab switches detected. Your test is now being submitted automatically."
                );

                if (timerInterval) {
                    clearInterval(timerInterval);
                }

                if (!isSubmitted) {
                    isSubmitted = true;
                    submitQuiz();
                }

            }, 300);
        }
    }
});
}

function backToTestService() {
    window.history.back();
}

// ----------------- Auto Submit on Page Exit (Draft Tests Only) -----------------
if (isDraftExamGuardEnabled) {
window.addEventListener("beforeunload", function (e) {

    // Skip duplicate submission if already submitted
    if (localStorage.getItem("quizSubmitted") === "true") return;

    // Mark as submitted (duplicate submit avoid)
    localStorage.setItem("quizSubmitted", "true");

    // Timer stop
    if (timerInterval) {
        clearInterval(timerInterval);
    }

    // Silent submit (without confirmation)
    submitQuiz();

    // Optional browser message (some browsers ignore this)
    e.preventDefault();
    e.returnValue = '';
});
}


