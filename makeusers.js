// Script to generate an array of 500 user objects and save to a JSON file
const fs = require('fs');

function generateUsers() {
  const users = [];
  const password = 'Password123!';

  for (let i = 1; i <= 500; i++) {
    users.push({
      username: `testuser${i}`,
      password: password
    });
  }

  fs.writeFileSync('users.json', JSON.stringify(users, null, 2));
  console.log('User data saved to users.json');
}

generateUsers();
