if (StudentAuth.requireAuth()) {
    const studentList = document.getElementById("studentList");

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
                const card = document.createElement("article");
                card.className = "student-card";

                const name = document.createElement("h3");
                name.textContent = student.name;

                const age = document.createElement("p");
                age.textContent = `Age: ${student.age}`;

                const grade = document.createElement("p");
                grade.textContent = `Grade: ${student.grade}`;

                card.append(name, age, grade);
                studentList.appendChild(card);
            });
        } catch (error) {
            if (!/Session expired/.test(error.message)) {
                console.error(error);
                studentList.textContent = "Server connection failed.";
            }
        }
    }

    loadStudents();
}
