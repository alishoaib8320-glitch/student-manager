if (StudentAuth.requireAuth()) {
    const studentList = document.getElementById("studentList");
    const editBox = document.getElementById("editBox");
    const editForm = document.getElementById("editStudentForm");
    const message = document.getElementById("message");

    const nameInput = document.getElementById("name");
    const gradeInput = document.getElementById("grade");
    const ageInput = document.getElementById("age");
    const cancelButton = document.getElementById("cancelButton");

    let currentStudentId = null;

    function showMessage(text, type) {
        message.textContent = text;
        message.className = type ? `message ${type}` : "message";
    }

    // Load all students
    async function loadStudents() {
        try {
            const response = await StudentAuth.apiFetch("/students");

            if (!response.ok) {
                studentList.textContent = await StudentAuth.readError(
                    response,
                    "Could not load students."
                );
                return;
            }

            const students = await response.json();
            studentList.replaceChildren();

            if (students.length === 0) {
                studentList.textContent = "No students found.";
                return;
            }

            students.forEach((student) => {
                const card = document.createElement("div");

                const name = document.createElement("h3");
                name.textContent = student.name;

                const grade = document.createElement("p");
                grade.textContent = `Grade: ${student.grade ?? "Not specified"}`;

                const age = document.createElement("p");
                age.textContent = `Age: ${student.age}`;

                const button = document.createElement("button");
                button.type = "button";
                button.textContent = "Edit";

                button.addEventListener("click", () => {
                    currentStudentId = student._id;

                    nameInput.value = student.name;
                    gradeInput.value = student.grade ?? "";
                    ageInput.value = student.age;

                    showMessage("", "");
                    editBox.hidden = false;
                    nameInput.focus();
                });

                card.append(name, grade, age, button);
                studentList.appendChild(card);
            });
        } catch (error) {
            if (!/Session expired/.test(error.message)) {
                console.error(error);
                studentList.textContent = "Server connection failed.";
            }
        }
    }

    // Save updated details
    editForm.addEventListener("submit", async (event) => {
        event.preventDefault();

        if (!currentStudentId) {
            showMessage("Select a student first.", "error");
            return;
        }

        const updatedStudent = {
            name: nameInput.value.trim(),
            grade: gradeInput.value.trim(),
            age: Number(ageInput.value),
        };

        if (
            !updatedStudent.name ||
            !updatedStudent.grade ||
            !Number.isInteger(updatedStudent.age) ||
            updatedStudent.age < 1
        ) {
            showMessage("Enter a valid name, grade, and age.", "error");
            return;
        }

        const button = editForm.querySelector('button[type="submit"]');
        button.disabled = true;

        try {
            const response = await StudentAuth.apiFetch(`/students/${currentStudentId}`, {
                method: "PUT",
                body: JSON.stringify(updatedStudent),
            });

            if (!response.ok) {
                showMessage(
                    await StudentAuth.readError(response, "Failed to update student."),
                    "error"
                );
                return;
            }

            showMessage("Student updated successfully!", "success");
            await loadStudents();
        } catch (error) {
            if (!/Session expired/.test(error.message)) {
                console.error(error);
                showMessage("Server connection failed.", "error");
            }
        } finally {
            button.disabled = false;
        }
    });

    // Cancel editing
    cancelButton.addEventListener("click", () => {
        currentStudentId = null;
        editBox.hidden = true;
        editForm.reset();
        showMessage("", "");
    });

    // Initial load
    loadStudents();
}
