if (StudentAuth.requireAuth()) {
    const studentList = document.getElementById("studentList");
    const message = document.getElementById("message");

    function showMessage(text, type) {
        message.textContent = text;
        message.className = type ? `message ${type}` : "message";
    }

    // Fetch and display all students
    async function getStudents() {
        try {
            const response = await StudentAuth.apiFetch("/students");

            if (!response.ok) {
                studentList.textContent = await StudentAuth.readError(
                    response,
                    "Failed to load the students."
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

                const age = document.createElement("p");
                age.textContent = `Age: ${student.age}`;

                const grade = document.createElement("p");
                grade.textContent = `Grade: ${student.grade}`;

                const button = document.createElement("button");
                button.type = "button";
                button.textContent = "Delete";

                button.addEventListener("click", async () => {
                    const confirmed = window.confirm(
                        `Are you sure you want to delete ${student.name}?`
                    );

                    if (!confirmed) {
                        return;
                    }

                    button.disabled = true;
                    await deleteStudent(student._id);
                    button.disabled = false;
                });

                card.append(name, age, grade, button);
                studentList.appendChild(card);
            });
        } catch (err) {
            if (!/Session expired/.test(err.message)) {
                console.error(err);
                studentList.textContent = "Server connection failed.";
            }
        }
    }

    // Delete a student by ID
    async function deleteStudent(id) {
        try {
            const response = await StudentAuth.apiFetch(`/students/${id}`, {
                method: "DELETE",
            });

            if (!response.ok) {
                showMessage(
                    await StudentAuth.readError(response, "Failed to delete the student."),
                    "error"
                );
                return;
            }

            showMessage("Student deleted successfully!", "success");

            // Refresh the list after deletion
            await getStudents();
        } catch (err) {
            if (!/Session expired/.test(err.message)) {
                console.error("Error deleting student:", err);
                showMessage("Server connection failed.", "error");
            }
        }
    }

    // Load students when the page opens
    getStudents();
}
