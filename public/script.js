if (StudentAuth.requireAuth()) {
    const form = document.getElementById("studentForm");
    const message = document.getElementById("message");

    function showMessage(text, type) {
        message.textContent = text;
        message.className = type ? `message ${type}` : "message";
    }

    form.addEventListener("submit", async (event) => {
        event.preventDefault();

        const name = document.getElementById("name").value.trim();
        const age = Number(document.getElementById("age").value);
        const grade = document.getElementById("grade").value.trim();

        if (!name || !grade || !Number.isInteger(age) || age < 1) {
            showMessage("Enter a valid name, age, and grade.", "error");
            return;
        }

        const button = form.querySelector('button[type="submit"]');
        button.disabled = true;

        try {
            const response = await StudentAuth.apiFetch("/students", {
                method: "POST",
                body: JSON.stringify({ name, age, grade }),
            });

            if (!response.ok) {
                showMessage(
                    await StudentAuth.readError(response, "Unable to add the student."),
                    "error"
                );
                return;
            }

            form.reset();
            showMessage("Student added successfully!", "success");
        } catch (error) {
            if (!/Session expired/.test(error.message)) {
                console.error(error);
                showMessage("Server connection failed.", "error");
            }
        } finally {
            button.disabled = false;
        }
    });
}
